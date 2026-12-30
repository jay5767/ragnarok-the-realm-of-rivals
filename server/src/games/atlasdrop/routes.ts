import crypto from "node:crypto";
import express from "express";
import { z } from "zod";
import type { RoomManager } from "../../core/RoomManager.js";
import type { RoomRecord } from "../../store/IRoomStore.js";
import { haversineKm, scoreFromKm, type AtlasDropState } from "./index.js";

export interface AtlasCountryCard {
  name: string;
  code: string;
  flag: string;
}

export const WORLD_ATLAS_COUNTRIES: AtlasCountryCard[] = [
  { name: "United States", code: "US", flag: "🇺🇸" },
  { name: "France", code: "FR", flag: "🇫🇷" },
  { name: "Japan", code: "JP", flag: "🇯🇵" },
  { name: "India", code: "IN", flag: "🇮🇳" },
  { name: "United Kingdom", code: "GB", flag: "🇬🇧" },
  { name: "Italy", code: "IT", flag: "🇮🇹" },
  { name: "Brazil", code: "BR", flag: "🇧🇷" },
  { name: "Australia", code: "AU", flag: "🇦🇺" },
  { name: "Canada", code: "CA", flag: "🇨🇦" },
  { name: "Germany", code: "DE", flag: "🇩🇪" },
  { name: "Spain", code: "ES", flag: "🇪🇸" },
  { name: "Mexico", code: "MX", flag: "🇲🇽" },
  { name: "Argentina", code: "AR", flag: "🇦🇷" },
  { name: "Chile", code: "CL", flag: "🇨🇱" },
  { name: "Peru", code: "PE", flag: "🇵🇪" },
  { name: "South Africa", code: "ZA", flag: "🇿🇦" },
  { name: "Egypt", code: "EG", flag: "🇪🇬" },
  { name: "Kenya", code: "KE", flag: "🇰🇪" },
  { name: "Morocco", code: "MA", flag: "🇲🇦" },
  { name: "New Zealand", code: "NZ", flag: "🇳🇿" },
  { name: "Norway", code: "NO", flag: "🇳🇴" },
  { name: "Iceland", code: "IS", flag: "🇮🇸" },
  { name: "Portugal", code: "PT", flag: "🇵🇹" },
  { name: "Greece", code: "GR", flag: "🇬🇷" },
  { name: "Turkey", code: "TR", flag: "🇹🇷" },
  { name: "South Korea", code: "KR", flag: "🇰🇷" },
  { name: "Singapore", code: "SG", flag: "🇸🇬" },
  { name: "Thailand", code: "TH", flag: "🇹🇭" },
  { name: "United Arab Emirates", code: "AE", flag: "🇦🇪" },
  { name: "Jordan", code: "JO", flag: "🇯🇴" },
  { name: "Bolivia", code: "BO", flag: "🇧🇴" },
  { name: "Ghana", code: "GH", flag: "🇬🇭" },
  { name: "Rwanda", code: "RW", flag: "🇷🇼" },
  { name: "Uzbekistan", code: "UZ", flag: "🇺🇿" },
];

const guessBodySchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  round_id: z.string().trim().min(1).max(120),
  player_id: z.string().trim().min(1).max(128).optional(),
});

const reportBodySchema = z.object({
  room_id: z.string().trim().min(1).max(32),
  user_id: z.string().trim().min(1).max(128),
  message_id: z.string().trim().min(1).max(128),
  reason: z.string().trim().min(2).max(280),
});

export interface ChatReportRecord {
  id: string;
  room_id: string;
  user_id: string;
  message_id: string;
  reason: string;
  createdAt: string;
}

export function createWorldAtlasRouter(deps: {
  roomManager: RoomManager;
  broadcastRoom: (room: RoomRecord) => void;
}) {
  const router = express.Router();
  const reports: ChatReportRecord[] = [];

  const handleGetCountries = (_req: express.Request, res: express.Response) => {
    res.json(WORLD_ATLAS_COUNTRIES);
  };
  router.get("/maps/countries", handleGetCountries);
  router.get("/api/maps/countries", handleGetCountries);

  const handlePostGuess = (req: express.Request, res: express.Response) => {
    const parsed = guessBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid guess payload. Expected finite lat (-90..90), lng (-180..180), and round_id.",
      });
      return;
    }

    const { lat, lng, round_id, player_id } = parsed.data;
    const rooms = deps.roomManager.findActiveRooms();

    let targetRoom: RoomRecord | undefined;
    for (const r of rooms) {
      if (r.status !== "PLAYING" || !r.gameState) continue;
      if (r.selectedGameId !== "atlas-drop") continue;
      const st = r.gameState as AtlasDropState;
      const currentRoundId = `${st.matchNonce}-r${st.round}`;
      if (currentRoundId === round_id || `${r.code}-r${st.round}` === round_id) {
        targetRoom = r;
        break;
      }
    }

    if (!targetRoom) {
      // Check if round_id matches a non-World-Atlas active game or non-existent round
      res.status(404).json({
        error: "Active World Atlas round not found for the given round_id.",
      });
      return;
    }

    if (targetRoom.selectedGameId !== "atlas-drop") {
      res.status(400).json({ error: "POST /guess accepts only World Atlas rounds." });
      return;
    }

    const state = targetRoom.gameState as AtlasDropState;
    if (state.phase !== "GUESSING") {
      res.status(400).json({ error: "This round has already ended." });
      return;
    }

    let resolvedPlayerId = player_id;
    if (!resolvedPlayerId) {
      const activePlayers = state.players;
      if (activePlayers.length === 1) {
        resolvedPlayerId = activePlayers[0].id;
      } else {
        res.status(400).json({ error: "player_id is required in multiplayer rooms." });
        return;
      }
    }

    const target = state.currentTarget;
    const distance_km = Math.round(haversineKm(lat, lng, target.lat, target.lng));
    const base = scoreFromKm(distance_km);
    const usedHint = state.hintUsedIds.includes(resolvedPlayerId);
    const penalty = usedHint ? 500 : 0;
    const points = Math.max(0, base - penalty);

    const actionRes = deps.roomManager.applyGameAction(
      targetRoom.code,
      resolvedPlayerId,
      "lock_pin",
      { lat, lng }
    );
    if (!actionRes.ok) {
      res.status(400).json({ error: actionRes.error });
      return;
    }

    if (actionRes.changed) {
      deps.broadcastRoom(actionRes.room);
    }

    const nextState = actionRes.room.gameState as AtlasDropState | null;
    const total_score =
      nextState?.scores[resolvedPlayerId] ??
      (actionRes.room.lastResult?.rankings.find((r) => r.playerId === resolvedPlayerId)?.score ??
        (state.scores[resolvedPlayerId] ?? 0) + points);

    res.json({
      distance_km,
      points,
      total_score,
      hint_penalty: penalty,
    });
  };
  router.post("/guess", handlePostGuess);
  router.post("/api/guess", handlePostGuess);

  const handlePostReport = (req: express.Request, res: express.Response) => {
    const parsed = reportBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: "Invalid report payload. Required: room_id, user_id, message_id, and reason (2-280 chars).",
      });
      return;
    }
    const record: ChatReportRecord = {
      id: crypto.randomUUID(),
      ...parsed.data,
      createdAt: new Date().toISOString(),
    };
    reports.push(record);
    if (reports.length > 500) {
      reports.splice(0, reports.length - 500);
    }
    res.status(201).json({ ok: true, id: record.id, createdAt: record.createdAt });
  };
  router.post("/reports", handlePostReport);
  router.post("/api/reports", handlePostReport);

  return router;
}
