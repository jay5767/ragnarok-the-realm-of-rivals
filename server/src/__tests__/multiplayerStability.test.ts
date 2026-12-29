import { describe, expect, it } from "vitest";
import { GameRegistry } from "../core/GameRegistry.js";
import { RoomManager } from "../core/RoomManager.js";
import { MemoryRoomStore } from "../store/MemoryRoomStore.js";
import { registerAllServerGames } from "../games/index.js";

describe("Multiplayer 2+ player stability across all games", () => {
  it("starts, views, ticks, and handles disconnect/reconnect without throwing for every game with 2+ players", () => {
    const registry = new GameRegistry();
    registerAllServerGames(registry);
    const store = new MemoryRoomStore();
    const manager = new RoomManager(store, registry);
    const catalog = registry.listCatalog();

    expect(catalog.length).toBeGreaterThanOrEqual(10);

    for (const meta of catalog) {
      const playerCount = Math.max(2, meta.minPlayers);
      const created = manager.createRoom("sock-1", "HostPlayer", meta.id);
      expect(created.ok).toBe(true);
      if (!created.ok) continue;

      const code = created.room.code;

      for (let i = 2; i <= playerCount; i++) {
        const joined = manager.joinRoom(`sock-${i}`, code, `Player${i}`);
        expect(joined.ok).toBe(true);
      }

      const started = manager.startGame("sock-1");
      expect(started.ok, `Failed to start ${meta.id}: ${!started.ok ? started.error : ""}`).toBe(true);
      if (!started.ok) continue;

      for (const p of started.room.players) {
        const snap = manager.buildSnapshot(started.room, p.id);
        expect(snap.code).toBe(code);
        expect(snap.status).toBe("PLAYING");
        expect(snap.gameView).not.toBeNull();
      }

      const baseNow = Date.now();
      for (let step = 1; step <= 10; step++) {
        const now = baseNow + step * 250;
        expect(() => manager.tick(now)).not.toThrow();
        expect(() => manager.tickGame(meta.id, now)).not.toThrow();
      }

      const p2 = started.room.players[1];
      const detached = manager.detachSocket("sock-2", baseNow + 3000);
      expect(detached).not.toBeNull();
      const reconnected = manager.reconnectRoom("sock-2-new", code, p2.sessionToken, baseNow + 3100);
      expect(reconnected.ok).toBe(true);

      for (let i = 1; i <= playerCount; i++) {
        manager.detachSocket(i === 2 ? "sock-2-new" : `sock-${i}`, baseNow + 4000);
      }
    }
  });
});
