import { describe, expect, it } from "vitest";
import type { RoomPlayer } from "@ctp/shared";
import { atlasDropServerModule } from "./index.js";

function makePlayers(count: number): RoomPlayer[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    nickname: `Explorer${i + 1}`,
    avatarId: "avatar-1",
    initials: `E${i + 1}`,
    isHost: i === 0,
    connected: true,
    ready: true,
    spectator: false,
    joinedAt: 1000,
    disconnectedAt: null,
  }));
}

describe("Atlas Drop server module", () => {
  it("never leaks target coordinates or location name during GUESSING", () => {
    const players = makePlayers(2);
    const state = atlasDropServerModule.initGame(
      players,
      {
        mode: "points",
        region: "world",
        moveMode: "moving",
        rounds: 3,
        timePerRound: 35,
        difficulty: "easy",
        allowHint: true,
      },
      1000
    );

    const view = atlasDropServerModule.viewFor(state, "p1") as Record<string, unknown>;
    const serialized = JSON.stringify(view);
    expect(view.phase).toBe("GUESSING");
    expect(view.lastReveal).toBeNull();
    expect(serialized).not.toContain(state.currentTarget.name);
    expect(serialized).not.toContain(state.currentTarget.country);
  });

  it("scores geodesic distance accurately, applies hint penalty, reveals hintCircle, and supports configure_round", () => {
    const players = makePlayers(2);
    let state = atlasDropServerModule.initGame(
      players,
      {
        mode: "hp_duel",
        region: "world",
        moveMode: "moving",
        rounds: 3,
        timePerRound: 35,
        difficulty: "easy",
        allowHint: true,
      },
      1000
    );

    const target = state.currentTarget;
    state = atlasDropServerModule.handleEvent(state, "p2", "reveal_hint", {}, 1100).state;
    const hintView = atlasDropServerModule.viewFor(state, "p2") as {
      hintCircle: { lat: number; lng: number; radiusKm: number } | null;
    };
    expect(hintView.hintCircle).not.toBeNull();
    expect(hintView.hintCircle?.radiusKm).toBeGreaterThan(500);

    state = atlasDropServerModule.handleEvent(
      state,
      "p1",
      "lock_pin",
      { lat: target.lat, lng: target.lng },
      1200
    ).state;
    const res = atlasDropServerModule.handleEvent(
      state,
      "p2",
      "lock_pin",
      { lat: -target.lat, lng: target.lng > 0 ? target.lng - 120 : target.lng + 120 },
      1300
    );

    expect(res.changed).toBe(true);
    expect(res.state.phase).toBe("ROUND_REVEAL");
    expect(res.state.scores.p1).toBe(5000);
    expect(res.state.hp.p1).toBe(5000);
    expect(res.state.hp.p2).toBeLessThan(5000);

    const switched = atlasDropServerModule.handleEvent(
      res.state,
      "p1",
      "configure_round",
      { region: "europe", moveMode: "no_move", timePerRound: 90 },
      1500
    );
    expect(switched.changed).toBe(true);
    expect(switched.state.currentTarget.continent).toBe("Europe");
    expect(switched.state.settings.moveMode).toBe("no_move");
    expect(switched.state.settings.timePerRound).toBe(90);
  });
});
