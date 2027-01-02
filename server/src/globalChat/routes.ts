import express, { type Request, type Response, type Router } from "express";
import { z } from "zod";
import type { AuthConfig } from "../auth/config.js";
import { requireCsrf, resolveUserFromRequest, verifyAdminFromRequest } from "../auth/routes.js";
import type { IDataStore, UserRecord } from "../db/types.js";

export interface GlobalChatChannelDef {
  id: string;
  name: string;
  category: string;
  description: string;
}

export interface GlobalChatOnlineMember {
  userId: string;
  playerId: string;
  displayName: string;
  avatarKey: string;
}

export const GLOBAL_CHAT_CHANNELS: GlobalChatChannelDef[] = [
  {
    id: "general",
    name: "general",
    category: "Community",
    description: "Main hangout for all RAGNAROK players",
  },
  {
    id: "introductions",
    name: "introductions",
    category: "Community",
    description: "Introduce yourself and meet new rivals",
  },
  {
    id: "gaming",
    name: "gaming",
    category: "Gaming & Squads",
    description: "Discuss strategies, game updates, and high scores",
  },
  {
    id: "looking-for-players",
    name: "looking-for-players",
    category: "Gaming & Squads",
    description: "Find teammates, share room codes, and squad up",
  },
  {
    id: "memes",
    name: "memes",
    category: "Lounge",
    description: "Share funny moments and gaming memes",
  },
  {
    id: "off-topic",
    name: "off-topic",
    category: "Lounge",
    description: "Chat about anything outside games",
  },
];

const VALID_CHANNEL_IDS = new Set(GLOBAL_CHAT_CHANNELS.map((c) => c.id));

const messageBodySchema = z
  .object({
    content: z.string().trim().min(1, "Message cannot be empty.").max(2000, "Message max 2000 characters."),
    replyToId: z.string().min(1).max(100).optional().nullable(),
  })
  .strict();

const editBodySchema = z
  .object({
    content: z.string().trim().min(1, "Message cannot be empty.").max(2000, "Message max 2000 characters."),
  })
  .strict();

const reactionBodySchema = z
  .object({
    emoji: z.string().trim().min(1).max(16),
  })
  .strict();

const slowmodeBodySchema = z
  .object({
    seconds: z.number().int().min(0).max(60),
  })
  .strict();

const muteBodySchema = z
  .object({
    userId: z.string().trim().min(1).max(100),
    minutes: z.number().int().min(0).max(1440),
  })
  .strict();

export function isValidGlobalChatChannel(channelId: string): boolean {
  return VALID_CHANNEL_IDS.has(channelId);
}

export function createGlobalChatRouter(opts: {
  store: IDataStore;
  getConfig: () => AuthConfig;
  getChannelOnlineMembers: (channelId: string) => GlobalChatOnlineMember[];
  emitChannelEvent?: (channelId: string, event: string, payload: unknown) => void;
  emitLobbyActivity?: (payload: { channelId: string; senderId: string; createdAt: string }) => void;
}): Router {
  const { store, getConfig, getChannelOnlineMembers, emitChannelEvent, emitLobbyActivity } = opts;
  const router = express.Router();
  const slowmodeByChannel = new Map<string, number>();
  const lastMessageAtByUserChannel = new Map<string, number>();
  const mutedUntilByUser = new Map<string, number>();
  const sendRateMap = new Map<string, { count: number; resetAt: number }>();

  async function requireAuth(req: Request, res: Response): Promise<UserRecord | null> {
    const user = await resolveUserFromRequest(req, store, getConfig());
    if (!user) {
      res.status(401).json({ ok: false, error: "Sign in required to participate in Global Chat." });
      return null;
    }
    return user;
  }

  function validateChannel(req: Request, res: Response): string | null {
    const channelId = String(req.params.channelId ?? "").trim();
    if (!VALID_CHANNEL_IDS.has(channelId)) {
      res.status(404).json({ ok: false, error: "Channel not found." });
      return null;
    }
    return channelId;
  }

  router.get("/api/global-chat/channels", (req, res) => {
    const isAdmin = Boolean(verifyAdminFromRequest(req, getConfig()));
    res.json({
      ok: true,
      isAdmin,
      channels: GLOBAL_CHAT_CHANNELS.map((c) => ({
        ...c,
        onlineCount: getChannelOnlineMembers(c.id).length,
        slowmodeSec: slowmodeByChannel.get(c.id) ?? 0,
      })),
    });
  });

  router.get("/api/global-chat/channels/:channelId/messages", async (req, res) => {
    const channelId = validateChannel(req, res);
    if (!channelId) return;

    const viewer = await resolveUserFromRequest(req, store, getConfig());
    const limitRaw = Number(req.query.limit ?? 40);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 100) : 40;
    const before =
      typeof req.query.before === "string" && req.query.before.trim() ? req.query.before.trim() : undefined;

    const data = await store.listGlobalChatMessages({
      channelId,
      viewerId: viewer?.id ?? null,
      limit,
      before,
    });

    res.json({
      ok: true,
      ...data,
      slowmodeSec: slowmodeByChannel.get(channelId) ?? 0,
      onlineMembers: getChannelOnlineMembers(channelId),
    });
  });

  router.post("/api/global-chat/channels/:channelId/messages", requireCsrf, async (req, res) => {
    const channelId = validateChannel(req, res);
    if (!channelId) return;
    const user = await requireAuth(req, res);
    if (!user) return;
    const isAdmin = Boolean(verifyAdminFromRequest(req, getConfig()));

    const mutedUntil = mutedUntilByUser.get(user.id) ?? 0;
    if (!isAdmin && mutedUntil > Date.now()) {
      const minsLeft = Math.max(1, Math.ceil((mutedUntil - Date.now()) / 60_000));
      res.status(403).json({ ok: false, error: `You are muted in Global Chat for ${minsLeft} more minute(s).` });
      return;
    }

    const slowmodeSec = slowmodeByChannel.get(channelId) ?? 0;
    if (!isAdmin && slowmodeSec > 0) {
      const key = `${user.id}:${channelId}`;
      const lastAt = lastMessageAtByUserChannel.get(key) ?? 0;
      const waitMs = slowmodeSec * 1000 - (Date.now() - lastAt);
      if (waitMs > 0) {
        res.status(429).json({
          ok: false,
          error: `Slowmode active: wait ${Math.ceil(waitMs / 1000)}s before sending again.`,
        });
        return;
      }
    }

    // In-memory sliding window check avoids extra DB roundtrips on every chat message
    const rlKey = `globalchat:send:${user.id}`;
    const rlNow = Date.now();
    const rlRec = sendRateMap.get(rlKey);
    if (!rlRec || rlNow > rlRec.resetAt) {
      sendRateMap.set(rlKey, { count: 1, resetAt: rlNow + 30_000 });
    } else if (rlRec.count >= 30) {
      res.status(429).json({ ok: false, error: "You are sending messages too fast. Slow down a moment." });
      return;
    } else {
      rlRec.count += 1;
    }

    const parsed = messageBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || "Invalid message." });
      return;
    }

    const replyToId = parsed.data.replyToId ?? null;
    if (replyToId) {
      const target = await store.getGlobalChatMessageById(replyToId, user.id);
      if (!target || target.channelId !== channelId) {
        res.status(400).json({ ok: false, error: "Invalid reply target." });
        return;
      }
    }

    const message = await store.createGlobalChatMessage({
      channelId,
      senderId: user.id,
      content: parsed.data.content,
      replyToId,
    });
    lastMessageAtByUserChannel.set(`${user.id}:${channelId}`, Date.now());

    emitChannelEvent?.(channelId, "global_chat:message", message);
    emitLobbyActivity?.({
      channelId,
      senderId: user.id,
      createdAt: message.createdAt,
    });
    res.status(201).json({ ok: true, message });
  });

  router.post("/api/global-chat/channels/:channelId/slowmode", requireCsrf, (req, res) => {
    const channelId = validateChannel(req, res);
    if (!channelId) return;
    if (!verifyAdminFromRequest(req, getConfig())) {
      res.status(403).json({ ok: false, error: "Admin access required." });
      return;
    }
    const parsed = slowmodeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Invalid slowmode duration." });
      return;
    }
    slowmodeByChannel.set(channelId, parsed.data.seconds);
    emitChannelEvent?.(channelId, "global_chat:slowmode", {
      channelId,
      slowmodeSec: parsed.data.seconds,
    });
    res.json({ ok: true, channelId, slowmodeSec: parsed.data.seconds });
  });

  router.post("/api/global-chat/mute", requireCsrf, (req, res) => {
    if (!verifyAdminFromRequest(req, getConfig())) {
      res.status(403).json({ ok: false, error: "Admin access required." });
      return;
    }
    const parsed = muteBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Invalid mute request." });
      return;
    }
    if (parsed.data.minutes === 0) {
      mutedUntilByUser.delete(parsed.data.userId);
      res.json({ ok: true, mutedUntil: null });
      return;
    }
    const mutedUntil = Date.now() + parsed.data.minutes * 60_000;
    mutedUntilByUser.set(parsed.data.userId, mutedUntil);
    res.json({ ok: true, mutedUntil: new Date(mutedUntil).toISOString() });
  });

  router.patch("/api/global-chat/channels/:channelId/messages/:messageId", requireCsrf, async (req, res) => {
    const channelId = validateChannel(req, res);
    if (!channelId) return;
    const user = await requireAuth(req, res);
    if (!user) return;

    const existing = await store.getGlobalChatMessageById(String(req.params.messageId ?? ""), user.id);
    if (!existing || existing.channelId !== channelId) {
      res.status(404).json({ ok: false, error: "Message not found." });
      return;
    }
    if (existing.senderId !== user.id) {
      res.status(403).json({ ok: false, error: "You can only edit your own messages." });
      return;
    }

    const parsed = editBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: parsed.error.issues[0]?.message || "Invalid message." });
      return;
    }

    const updated = await store.editGlobalChatMessage(existing.id, user.id, parsed.data.content);
    if (!updated) {
      res.status(404).json({ ok: false, error: "Message not found." });
      return;
    }

    emitChannelEvent?.(channelId, "global_chat:updated", updated);
    res.json({ ok: true, message: updated });
  });

  router.delete("/api/global-chat/channels/:channelId/messages/:messageId", requireCsrf, async (req, res) => {
    const channelId = validateChannel(req, res);
    if (!channelId) return;
    const isAdmin = Boolean(verifyAdminFromRequest(req, getConfig()));
    const user = await resolveUserFromRequest(req, store, getConfig());
    if (!user && !isAdmin) {
      res.status(401).json({ ok: false, error: "Sign in required to participate in Global Chat." });
      return;
    }

    const viewerId = user?.id ?? null;
    const existing = await store.getGlobalChatMessageById(String(req.params.messageId ?? ""), viewerId);
    if (!existing || existing.channelId !== channelId) {
      res.status(404).json({ ok: false, error: "Message not found." });
      return;
    }
    if (!isAdmin && existing.senderId !== user?.id) {
      res.status(403).json({ ok: false, error: "You can only delete your own messages." });
      return;
    }

    const ok = await store.deleteGlobalChatMessage(existing.id, user?.id ?? "admin", isAdmin);
    if (!ok) {
      res.status(404).json({ ok: false, error: "Message not found." });
      return;
    }

    emitChannelEvent?.(channelId, "global_chat:deleted", {
      channelId,
      messageId: existing.id,
    });
    res.json({ ok: true });
  });

  router.post("/api/global-chat/channels/:channelId/messages/:messageId/reactions", requireCsrf, async (req, res) => {
    const channelId = validateChannel(req, res);
    if (!channelId) return;
    const user = await requireAuth(req, res);
    if (!user) return;

    const existing = await store.getGlobalChatMessageById(String(req.params.messageId ?? ""), user.id);
    if (!existing || existing.channelId !== channelId) {
      res.status(404).json({ ok: false, error: "Message not found." });
      return;
    }

    const parsed = reactionBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ ok: false, error: "Invalid emoji reaction." });
      return;
    }

    const reactions = await store.toggleGlobalChatMessageReaction(existing.id, user.id, parsed.data.emoji);
    if (!reactions) {
      res.status(404).json({ ok: false, error: "Message not found." });
      return;
    }

    emitChannelEvent?.(channelId, "global_chat:reaction", {
      channelId,
      messageId: existing.id,
      actorUserId: user.id,
      reactions: reactions.map((r) => ({ emoji: r.emoji, count: r.count })),
    });
    res.json({ ok: true, reactions });
  });

  return router;
}
