import { z } from "zod";
import type {
  GameMeta,
  GameRankingEntry,
  GameResultSummary,
  RoomPlayer,
} from "@ctp/shared";
import type { ServerGameModule } from "../../core/GameRegistry.js";
import { ATLAS_LOCATIONS, type AtlasLocation } from "./locations.js";

export type AtlasDropMode = "points" | "hp_duel";
export type AtlasDropPhase = "GUESSING" | "ROUND_REVEAL";
export type AtlasRegion =
  | "world"
  | "europe"
  | "asia"
  | "north_america"
  | "south_america"
  | "africa"
  | "oceania";
export type AtlasMoveMode = "moving" | "no_move" | "nmpz";

export interface AtlasDropSettings {
  mode: AtlasDropMode;
  region: AtlasRegion;
  moveMode: AtlasMoveMode;
  rounds: number;
  timePerRound: number;
  difficulty: "easy" | "medium" | "hard" | "mixed";
  allowHint: boolean;
}

export interface AtlasGuessEntry {
  playerId: string;
  lat: number;
  lng: number;
  distanceKm: number;
  baseScore: number;
  hintPenalty: number;
  finalScore: number;
  lockedAt: number;
}

export interface AtlasRoundReveal {
  round: number;
  target: {
    name: string;
    country: string;
    continent: string;
    lat: number;
    lng: number;
  };
  guesses: Array<AtlasGuessEntry & { nickname: string; damageTaken: number }>;
}

export interface AtlasDropState {
  players: RoomPlayer[];
  settings: AtlasDropSettings;
  phase: AtlasDropPhase;
  round: number;
  totalRounds: number;
  deck: AtlasLocation[];
  currentTarget: AtlasLocation;
  roundStartedAt: number;
  roundDeadline: number;
  revealDeadline: number | null;
  guesses: Record<string, { lat: number; lng: number; lockedAt: number }>;
  hintUsedIds: string[];
  scores: Record<string, number>;
  hp: Record<string, number>;
  lastReveal: AtlasRoundReveal | null;
}

export const atlasDropSettingsSchema = z.object({
  mode: z.enum(["points", "hp_duel"]),
  region: z.enum(["world", "europe", "asia", "north_america", "south_america", "africa", "oceania"]),
  moveMode: z.enum(["moving", "no_move", "nmpz"]),
  rounds: z.coerce.number().int().min(3).max(10),
  timePerRound: z.coerce.number().int().min(15).max(180),
  difficulty: z.enum(["easy", "medium", "hard", "mixed"]),
  allowHint: z.boolean(),
});

const DEFAULT_SETTINGS: AtlasDropSettings = {
  mode: "points",
  region: "world",
  moveMode: "moving",
  rounds: 5,
  timePerRound: 60,
  difficulty: "mixed",
  allowHint: true,
};

export const ATLAS_DROP_META: GameMeta = {
  id: "atlas-drop",
  name: "Atlas Drop",
  description: "Decode kinetic world telemetry clues and drop your pin closest to the real-world target!",
  minPlayers: 1,
  maxPlayers: 12,
  soloAllowed: true,
  implemented: true,
  howToPlay: {
    summary:
      "Read live geographical telemetry (biome, elevation, hemisphere, and landmark clues), pan and zoom the interactive world atlas, and lock in your pin before time runs out.",
    steps: [
      "Inspect the mystery location's biome, climate, and progressive field clues.",
      "Tap anywhere on the interactive world atlas to drop your kinetic radar pin.",
      "Lock in your guess to score up to 5,000 points by geodesic distance—or outlast rivals in HP Duel mode!",
    ],
  },
  defaultSettings: DEFAULT_SETTINGS as unknown as Record<string, unknown>,
  settingsSchema: [
    {
      key: "mode",
      label: "Mode",
      type: "select",
      options: [
        { value: "points", label: "Classic Points", description: "Highest total score across all rounds wins." },
        { value: "hp_duel", label: "HP Duel", description: "Start with 5,000 HP; round gaps deal damage until 1 player survives." },
      ],
    },
    {
      key: "region",
      label: "World Region",
      type: "select",
      options: [
        { value: "world", label: "World" },
        { value: "europe", label: "Europe" },
        { value: "asia", label: "Asia" },
        { value: "north_america", label: "North America" },
        { value: "south_america", label: "South America" },
        { value: "africa", label: "Africa" },
        { value: "oceania", label: "Oceania" },
      ],
    },
    {
      key: "moveMode",
      label: "Street Movement",
      type: "select",
      options: [
        { value: "moving", label: "Moving" },
        { value: "no_move", label: "No Move" },
        { value: "nmpz", label: "NMPZ (Fixed)" },
      ],
    },
    {
      key: "difficulty",
      label: "Difficulty",
      type: "select",
      options: [
        { value: "mixed", label: "Mixed" },
        { value: "easy", label: "Easy (Famous Landmarks)" },
        { value: "medium", label: "Medium (Global Cities & Wonders)" },
        { value: "hard", label: "Hard (Remote & Niche)" },
      ],
    },
    {
      key: "rounds",
      label: "Rounds",
      type: "number",
      min: 3,
      max: 10,
      step: 1,
    },
    {
      key: "timePerRound",
      label: "Round Timer",
      type: "select",
      options: [
        { value: "35", label: "35s" },
        { value: "60", label: "60s" },
        { value: "90", label: "90s" },
        { value: "120", label: "120s" },
      ],
    },
    {
      key: "allowHint",
      label: "Allow Field Hint (-400 pts)",
      type: "boolean",
    },
  ],
};

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function scoreFromKm(km: number): number {
  if (km <= 15) return 5000;
  return Math.max(0, Math.round(5000 * Math.exp(-km / 1800)));
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const REGION_TO_CONTINENT: Record<AtlasRegion, string | null> = {
  world: null,
  europe: "Europe",
  asia: "Asia",
  north_america: "North America",
  south_america: "South America",
  africa: "Africa",
  oceania: "Oceania",
};

function computeHintCircle(target: AtlasLocation, round: number): { lat: number; lng: number; radiusKm: number } {
  let hash = round * 2654435761;
  for (let i = 0; i < target.id.length; i++) {
    hash = (hash * 31 + target.id.charCodeAt(i)) >>> 0;
  }
  const angle = ((hash % 360) * Math.PI) / 180;
  const radiusKm = 920;
  const offsetKm = 240 + ((hash >>> 8) % 340); // keeps real pin well inside 920km ring, off-center
  const dLat = (offsetKm * Math.sin(angle)) / 111.32;
  const cosLat = Math.max(0.25, Math.cos((target.lat * Math.PI) / 180));
  const dLng = (offsetKm * Math.cos(angle)) / (111.32 * cosLat);
  const lat = Math.max(-78, Math.min(78, target.lat + dLat));
  let lng = target.lng + dLng;
  if (lng > 180) lng -= 360;
  if (lng < -180) lng += 360;
  return { lat, lng, radiusKm };
}

function buildDeck(
  difficulty: AtlasDropSettings["difficulty"],
  region: AtlasRegion,
  count: number
): AtlasLocation[] {
  const continent = REGION_TO_CONTINENT[region];
  const byRegion = continent
    ? ATLAS_LOCATIONS.filter((l) => l.continent === continent)
    : ATLAS_LOCATIONS;
  const regionalPool = byRegion.length > 0 ? byRegion : ATLAS_LOCATIONS;
  const filtered =
    difficulty === "mixed"
      ? regionalPool
      : regionalPool.filter((l) => l.difficulty === difficulty);
  const pool = filtered.length >= count ? filtered : regionalPool.length >= count ? regionalPool : ATLAS_LOCATIONS;
  return shuffle(pool).slice(0, count);
}

function buildSummary(state: AtlasDropState): GameResultSummary {
  const isHp = state.settings.mode === "hp_duel" && state.players.length > 1;
  const sorted = [...state.players].sort((a, b) => {
    if (isHp) {
      const hpDiff = (state.hp[b.id] ?? 0) - (state.hp[a.id] ?? 0);
      if (hpDiff !== 0) return hpDiff;
    }
    return (state.scores[b.id] ?? 0) - (state.scores[a.id] ?? 0);
  });

  const topMetric = isHp
    ? state.hp[sorted[0]?.id ?? ""] ?? 0
    : state.scores[sorted[0]?.id ?? ""] ?? 0;

  const rankings: GameRankingEntry[] = sorted.map((p, idx) => {
    const metric = isHp ? state.hp[p.id] ?? 0 : state.scores[p.id] ?? 0;
    return {
      playerId: p.id,
      nickname: p.nickname,
      avatarId: p.avatarId,
      rank: idx + 1,
      score: state.scores[p.id] ?? 0,
      isWinner: metric === topMetric,
      statLine: isHp ? `${state.hp[p.id] ?? 0} HP · ${state.scores[p.id] ?? 0} pts` : `${state.scores[p.id] ?? 0} pts`,
    };
  });

  return {
    gameId: ATLAS_DROP_META.id,
    rankings,
    awards: [],
    details: {
      mode: state.settings.mode,
      roundsPlayed: state.round,
    },
  };
}

function resolveRound(state: AtlasDropState, now: number): {
  nextState: AtlasDropState;
  finished?: GameResultSummary;
} {
  const target = state.currentTarget;
  const entries: Array<AtlasGuessEntry & { nickname: string }> = state.players
    .filter((p) => (state.settings.mode !== "hp_duel" || (state.hp[p.id] ?? 0) > 0))
    .map((p) => {
      const g = state.guesses[p.id];
      const usedHint = state.hintUsedIds.includes(p.id);
      if (!g) {
        return {
          playerId: p.id,
          nickname: p.nickname,
          lat: 0,
          lng: 0,
          distanceKm: 20000,
          baseScore: 0,
          hintPenalty: 0,
          finalScore: 0,
          lockedAt: now,
        };
      }
      const km = Math.round(haversineKm(g.lat, g.lng, target.lat, target.lng));
      const base = scoreFromKm(km);
      const penalty = usedHint ? Math.min(base, 400) : 0;
      return {
        playerId: p.id,
        nickname: p.nickname,
        lat: g.lat,
        lng: g.lng,
        distanceKm: km,
        baseScore: base,
        hintPenalty: penalty,
        finalScore: Math.max(0, base - penalty),
        lockedAt: g.lockedAt,
      };
    });

  const bestScore = entries.reduce((m, e) => Math.max(m, e.finalScore), 0);
  const nextScores = { ...state.scores };
  const nextHp = { ...state.hp };

  const guessesWithDamage = entries.map((e) => {
    nextScores[e.playerId] = (nextScores[e.playerId] ?? 0) + e.finalScore;
    let damageTaken = 0;
    if (state.settings.mode === "hp_duel" && state.players.length > 1) {
      damageTaken = Math.max(0, bestScore - e.finalScore);
      nextHp[e.playerId] = Math.max(0, (nextHp[e.playerId] ?? 5000) - damageTaken);
    }
    return { ...e, damageTaken };
  });

  const reveal: AtlasRoundReveal = {
    round: state.round,
    target: {
      name: target.name,
      country: target.country,
      continent: target.continent,
      lat: target.lat,
      lng: target.lng,
    },
    guesses: guessesWithDamage.sort((a, b) => b.finalScore - a.finalScore),
  };

  const aliveAfter = state.players.filter((p) => (nextHp[p.id] ?? 0) > 0);
  const hpEliminated =
    state.settings.mode === "hp_duel" && state.players.length > 1 && aliveAfter.length <= 1;
  const isFinalRound = state.round >= state.totalRounds || hpEliminated;

  const nextState: AtlasDropState = {
    ...state,
    phase: "ROUND_REVEAL",
    scores: nextScores,
    hp: nextHp,
    lastReveal: reveal,
    revealDeadline: isFinalRound ? now + 4500 : now + 6500,
  };

  return { nextState };
}

function advanceRound(state: AtlasDropState, now: number): {
  state: AtlasDropState;
  finished?: GameResultSummary;
} {
  const aliveAfter = state.players.filter((p) => (state.hp[p.id] ?? 0) > 0);
  const hpEliminated =
    state.settings.mode === "hp_duel" && state.players.length > 1 && aliveAfter.length <= 1;

  if (state.round >= state.totalRounds || hpEliminated) {
    return { state, finished: buildSummary(state) };
  }

  const nextRound = state.round + 1;
  const nextTarget = state.deck[nextRound - 1] ?? state.deck[0];
  return {
    state: {
      ...state,
      phase: "GUESSING",
      round: nextRound,
      currentTarget: nextTarget,
      roundStartedAt: now,
      roundDeadline: now + state.settings.timePerRound * 1000,
      revealDeadline: null,
      guesses: {},
      hintUsedIds: [],
    },
  };
}

export const atlasDropServerModule: ServerGameModule<AtlasDropState, AtlasDropSettings> = {
  meta: ATLAS_DROP_META,
  settingsSchema: atlasDropSettingsSchema,
  defaultSettings: DEFAULT_SETTINGS,

  initGame(players, rawSettings, now) {
    const parsed = atlasDropSettingsSchema.safeParse({ ...DEFAULT_SETTINGS, ...rawSettings });
    const settings = parsed.success ? parsed.data : DEFAULT_SETTINGS;
    const deck = buildDeck(settings.difficulty, settings.region, settings.rounds);
    const scores: Record<string, number> = {};
    const hp: Record<string, number> = {};
    for (const p of players) {
      scores[p.id] = 0;
      hp[p.id] = 5000;
    }

    return {
      players,
      settings,
      phase: "GUESSING",
      round: 1,
      totalRounds: settings.rounds,
      deck,
      currentTarget: deck[0],
      roundStartedAt: now,
      roundDeadline: now + settings.timePerRound * 1000,
      revealDeadline: null,
      guesses: {},
      hintUsedIds: [],
      scores,
      hp,
      lastReveal: null,
    };
  },

  handleEvent(state, playerId, eventType, payload, now) {
    const player = state.players.find((p) => p.id === playerId);
    if (!player) return { state, changed: false, error: "Player not in game." };

    if (eventType === "reveal_hint") {
      if (state.phase !== "GUESSING" || !state.settings.allowHint) {
        return { state, changed: false };
      }
      if (state.hintUsedIds.includes(playerId)) {
        return { state, changed: false };
      }
      return {
        state: { ...state, hintUsedIds: [...state.hintUsedIds, playerId] },
        changed: true,
      };
    }

    if (eventType === "lock_pin") {
      if (state.phase !== "GUESSING") {
        return { state, changed: false, error: "Round already ended." };
      }
      if (state.settings.mode === "hp_duel" && (state.hp[playerId] ?? 0) <= 0) {
        return { state, changed: false, error: "Eliminated players cannot guess." };
      }
      const p = payload as { lat?: number; lng?: number } | undefined;
      const lat = Number(p?.lat);
      const lng = Number(p?.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
        return { state, changed: false, error: "Invalid map coordinates." };
      }

      const nextGuesses = {
        ...state.guesses,
        [playerId]: { lat, lng, lockedAt: now },
      };
      const updated: AtlasDropState = { ...state, guesses: nextGuesses };

      const activePlayers = state.players.filter(
        (pl) => state.settings.mode !== "hp_duel" || (state.hp[pl.id] ?? 0) > 0
      );
      if (activePlayers.length > 0 && activePlayers.every((pl) => Boolean(nextGuesses[pl.id]))) {
        const { nextState, finished } = resolveRound(updated, now);
        return { state: nextState, changed: true, finished };
      }
      return { state: updated, changed: true };
    }

    if (eventType === "next_round") {
      if (state.phase !== "ROUND_REVEAL") return { state, changed: false };
      if (!player.isHost) {
        return { state, changed: false, error: "Only host can advance early." };
      }
      const adv = advanceRound(state, now);
      return { state: adv.state, changed: true, finished: adv.finished };
    }

    if (eventType === "configure_round") {
      if (!player.isHost && state.players.length > 1) {
        return { state, changed: false, error: "Only the host can change map & mode." };
      }
      const raw = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
      const merged = atlasDropSettingsSchema.safeParse({
        ...state.settings,
        ...(raw.region !== undefined ? { region: raw.region } : {}),
        ...(raw.moveMode !== undefined ? { moveMode: raw.moveMode } : {}),
        ...(raw.timePerRound !== undefined ? { timePerRound: raw.timePerRound } : {}),
        ...(raw.difficulty !== undefined ? { difficulty: raw.difficulty } : {}),
      });
      if (!merged.success) {
        return { state, changed: false, error: "Invalid map configuration." };
      }
      const nextSettings = merged.data;
      const deck = buildDeck(nextSettings.difficulty, nextSettings.region, nextSettings.rounds);
      const resetScores: Record<string, number> = {};
      const resetHp: Record<string, number> = {};
      for (const pl of state.players) {
        resetScores[pl.id] = 0;
        resetHp[pl.id] = 5000;
      }
      return {
        state: {
          ...state,
          settings: nextSettings,
          phase: "GUESSING",
          round: 1,
          totalRounds: nextSettings.rounds,
          deck,
          currentTarget: deck[0],
          roundStartedAt: now,
          roundDeadline: now + nextSettings.timePerRound * 1000,
          revealDeadline: null,
          guesses: {},
          hintUsedIds: [],
          scores: resetScores,
          hp: resetHp,
          lastReveal: null,
        },
        changed: true,
      };
    }

    return { state, changed: false };
  },

  onTick(state, now) {
    if (state.phase === "GUESSING" && now >= state.roundDeadline) {
      const { nextState, finished } = resolveRound(state, now);
      return { state: nextState, changed: true, finished };
    }
    if (state.phase === "ROUND_REVEAL" && state.revealDeadline && now >= state.revealDeadline) {
      const adv = advanceRound(state, now);
      return { state: adv.state, changed: true, finished: adv.finished };
    }
    return { state, changed: false };
  },

  viewFor(state, playerId) {
    const usedHint = state.hintUsedIds.includes(playerId);
    const t = state.currentTarget;
    return {
      mode: state.settings.mode,
      region: state.settings.region,
      moveMode: state.settings.moveMode,
      difficulty: state.settings.difficulty,
      phase: state.phase,
      round: state.round,
      totalRounds: state.totalRounds,
      timePerRound: state.settings.timePerRound,
      roundDeadline: state.roundDeadline,
      revealDeadline: state.revealDeadline,
      allowHint: state.settings.allowHint,
      lockedPlayerIds: Object.keys(state.guesses),
      myGuess: state.guesses[playerId] ?? null,
      usedHint,
      hintCircle: usedHint ? computeHintCircle(t, state.round) : null,
      scores: state.scores,
      hp: state.hp,
      cameraCoords: { lat: t.lat, lng: t.lng },
      telemetry: {
        biome: t.biome,
        elevationM: t.elevationM,
        hemisphere: `${t.lat >= 0 ? "Northern" : "Southern"} · ${t.lng >= 0 ? "Eastern" : "Western"}`,
        clue1: t.clue1,
        clue2: t.clue2,
        hint: usedHint ? t.hint : null,
      },
      lastReveal: state.phase === "ROUND_REVEAL" ? state.lastReveal : null,
    };
  },
};
