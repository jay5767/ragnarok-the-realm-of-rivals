import express from "express";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Server } from "node:http";
import { MemoryDataStore } from "../db/memoryStore.js";
import type { AuthConfig } from "../auth/config.js";
import {
  ADMIN_COOKIE_NAME,
  CSRF_COOKIE_NAME,
  USER_COOKIE_NAME,
  sha256WithSecret,
  signPayload,
} from "../auth/crypto.js";
import { createGlobalChatRouter } from "./routes.js";

function makeTestConfig(): AuthConfig {
  return {
    environment: "test",
    isProd: false,
    sessionSecret: "test-secret-key-for-global-chat-vitest",
    adminPasswordHash: "",
    adminPath: "ops-test",
    resendApiKey: "",
    resendFrom: "Ragnarok <onboarding@resend.dev>",
    googleClientId: "",
    googleClientSecret: "",
    githubClientId: "",
    githubClientSecret: "",
    allowedOrigins: [],
  };
}

describe("Global Chat API", () => {
  const store = new MemoryDataStore();
  const cfg = makeTestConfig();
  let server: Server;
  let baseUrl = "";
  let aliceCookie = "";
  let bobCookie = "";
  let adminCookie = "";
  const csrfToken = "test-csrf-token-globalchat-123";
  const emittedEvents: Array<{ channelId: string; event: string }> = [];
  const emittedLobby: Array<{ channelId: string; senderId: string }> = [];

  async function makeSessionCookie(userId: string): Promise<string> {
    const rawToken = `tok-${userId}`;
    const tokenHash = sha256WithSecret(rawToken, cfg.sessionSecret);
    await store.createSession(userId, tokenHash, new Date(Date.now() + 3600_000).toISOString());
    return `${USER_COOKIE_NAME}=${encodeURIComponent(rawToken)}; ${CSRF_COOKIE_NAME}=${csrfToken}`;
  }

  beforeAll(async () => {
    const alice = await store.createUser({ email: "gc_alice@example.com", displayName: "Alice" });
    const bob = await store.createUser({ email: "gc_bob@example.com", displayName: "Bob" });
    aliceCookie = await makeSessionCookie(alice.id);
    bobCookie = await makeSessionCookie(bob.id);
    const adminSigned = signPayload({ role: "admin", exp: Date.now() + 60_000 }, cfg.sessionSecret);
    adminCookie = `${ADMIN_COOKIE_NAME}=${encodeURIComponent(adminSigned)}; ${CSRF_COOKIE_NAME}=${csrfToken}`;

    const app = express();
    app.use(express.json());
    app.use(
      createGlobalChatRouter({
        store,
        getConfig: () => cfg,
        getChannelOnlineMembers: (channelId) =>
          channelId === "general"
            ? [{ userId: alice.id, playerId: alice.playerId, displayName: alice.displayName, avatarKey: alice.avatarKey }]
            : [],
        emitChannelEvent: (channelId, event) => {
          emittedEvents.push({ channelId, event });
        },
        emitLobbyActivity: (payload) => {
          emittedLobby.push({ channelId: payload.channelId, senderId: payload.senderId });
        },
      })
    );
    server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") throw new Error("Failed to bind");
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it("lists all 6 default channels with categories", async () => {
    const res = await fetch(`${baseUrl}/api/global-chat/channels`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as { ok: boolean; channels: Array<{ id: string; onlineCount: number }> };
    expect(data.ok).toBe(true);
    expect(data.channels.map((c) => c.id)).toEqual([
      "general",
      "introductions",
      "gaming",
      "looking-for-players",
      "memes",
      "off-topic",
    ]);
    expect(data.channels[0]!.onlineCount).toBe(1);
  });

  it("supports creating, replying, editing, reacting, paginating, and deleting messages", async () => {
    // Unauthenticated send is rejected (403 without CSRF, 401 without session)
    const noCsrf = await fetch(`${baseUrl}/api/global-chat/channels/general/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: "hello" }),
    });
    expect(noCsrf.status).toBe(403);

    const unauth = await fetch(`${baseUrl}/api/global-chat/channels/general/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `${CSRF_COOKIE_NAME}=${csrfToken}`,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ content: "hello" }),
    });
    expect(unauth.status).toBe(401);

    // Alice posts first message
    const r1 = await fetch(`${baseUrl}/api/global-chat/channels/general/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: aliceCookie,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ content: "Hello RAGNAROK!" }),
    });
    expect(r1.status).toBe(201);
    const d1 = (await r1.json()) as { message: { id: string; content: string } };
    expect(d1.message.content).toBe("Hello RAGNAROK!");

    // Bob replies to Alice
    const r2 = await fetch(`${baseUrl}/api/global-chat/channels/general/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: bobCookie,
        "X-CSRF-Token": csrfToken,
      },
      body: JSON.stringify({ content: "Hey Alice!", replyToId: d1.message.id }),
    });
    expect(r2.status).toBe(201);
    const d2 = (await r2.json()) as { message: { id: string; replyTo: { id: string } | null } };
    expect(d2.message.replyTo?.id).toBe(d1.message.id);

    // Bob cannot edit Alice's message
    const forbiddenEdit = await fetch(
      `${baseUrl}/api/global-chat/channels/general/messages/${d1.message.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: bobCookie,
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({ content: "Hacked" }),
      }
    );
    expect(forbiddenEdit.status).toBe(403);

    // Alice edits her message
    const okEdit = await fetch(
      `${baseUrl}/api/global-chat/channels/general/messages/${d1.message.id}`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Cookie: aliceCookie,
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({ content: "Hello RAGNAROK! (updated)" }),
      }
    );
    expect(okEdit.status).toBe(200);
    const edited = (await okEdit.json()) as { message: { content: string; editedAt: string | null } };
    expect(edited.message.content).toBe("Hello RAGNAROK! (updated)");
    expect(edited.message.editedAt).toBeTruthy();

    // Bob reacts with 🔥
    const reactRes = await fetch(
      `${baseUrl}/api/global-chat/channels/general/messages/${d1.message.id}/reactions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Cookie: bobCookie,
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({ emoji: "🔥" }),
      }
    );
    expect(reactRes.status).toBe(200);
    const reactData = (await reactRes.json()) as {
      reactions: Array<{ emoji: string; count: number; reactedByMe: boolean }>;
    };
    expect(reactData.reactions[0]?.emoji).toBe("🔥");
    expect(reactData.reactions[0]?.count).toBe(1);

    // List messages with limit=1 pagination
    const page1 = await fetch(`${baseUrl}/api/global-chat/channels/general/messages?limit=1`);
    const p1Data = (await page1.json()) as {
      messages: Array<{ id: string; createdAt: string }>;
      hasMore: boolean;
    };
    expect(p1Data.messages.length).toBe(1);
    expect(p1Data.hasMore).toBe(true);

    const page2 = await fetch(
      `${baseUrl}/api/global-chat/channels/general/messages?limit=1&before=${encodeURIComponent(p1Data.messages[0]!.createdAt)}`
    );
    const p2Data = (await page2.json()) as {
      messages: Array<{ id: string }>;
      hasMore: boolean;
    };
    expect(p2Data.messages.length).toBe(1);
    expect(p2Data.messages[0]!.id).toBe(d1.message.id);
    expect(p2Data.hasMore).toBe(false);

    // Alice deletes her message
    const delRes = await fetch(
      `${baseUrl}/api/global-chat/channels/general/messages/${d1.message.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: aliceCookie,
          "X-CSRF-Token": csrfToken,
        },
      }
    );
    expect(delRes.status).toBe(200);

    // Only Bob's message remains
    const afterDel = await fetch(`${baseUrl}/api/global-chat/channels/general/messages`);
    const afterData = (await afterDel.json()) as { messages: Array<{ id: string }> };
    expect(afterData.messages.length).toBe(1);
    expect(afterData.messages[0]!.id).toBe(d2.message.id);

    // Non-admin (Alice) cannot delete Bob's message
    const nonAdminDel = await fetch(
      `${baseUrl}/api/global-chat/channels/general/messages/${d2.message.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: aliceCookie,
          "X-CSRF-Token": csrfToken,
        },
      }
    );
    expect(nonAdminDel.status).toBe(403);

    // Admin check endpoint & admin delete on Bob's message
    const adminCheck = await fetch(`${baseUrl}/api/global-chat/channels`, {
      headers: { Cookie: adminCookie },
    });
    const adminCheckData = (await adminCheck.json()) as { isAdmin: boolean };
    expect(adminCheckData.isAdmin).toBe(true);

    const adminDel = await fetch(
      `${baseUrl}/api/global-chat/channels/general/messages/${d2.message.id}`,
      {
        method: "DELETE",
        headers: {
          Cookie: adminCookie,
          "X-CSRF-Token": csrfToken,
        },
      }
    );
    expect(adminDel.status).toBe(200);

    // Verify real-time events were emitted for channel + lobby
    expect(emittedEvents.some((e) => e.channelId === "general" && e.event === "global_chat:message")).toBe(true);
    expect(emittedEvents.some((e) => e.channelId === "general" && e.event === "global_chat:deleted")).toBe(true);
    expect(emittedLobby.some((e) => e.channelId === "general")).toBe(true);
  });
});
