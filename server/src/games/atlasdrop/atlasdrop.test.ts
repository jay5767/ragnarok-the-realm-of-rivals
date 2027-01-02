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

  it("defaults to 5 rounds / 120s timer, deducts 500 for hint, auto-submits draft pins on timeout, and scores 2v2 closest player", () => {
    const players = makePlayers(4);
    let state = atlasDropServerModule.initGame(
      players,
      { ...atlasDropServerModule.defaultSettings, mode: "team_2v2" },
      1000
    );
    expect(state.totalRounds).toBe(5);
    expect(state.roundDeadline).toBe(121_000);

    const t = state.currentTarget;
    state = atlasDropServerModule.handleEvent(state, "p1", "reveal_hint", {}, 2000).state;
    const v1 = atlasDropServerModule.viewFor(state, "p1") as {
      telemetry: { continent?: string | null };
    };
    expect(v1.telemetry.continent).toBe(t.continent);

    state = atlasDropServerModule.handleEvent(
      state,
      "p1",
      "draft_pin",
      { lat: t.lat, lng: t.lng },
      3000
    ).state;

    // Trigger 120s expiry timeout
    const timedOut = atlasDropServerModule.onTick!(state, 121_000);
    expect(timedOut.changed).toBe(true);
    expect(timedOut.state.phase).toBe("ROUND_REVEAL");
    expect(timedOut.state.revealDeadline).toBe(126_000); // 5s results window
    expect(timedOut.state.scores.p1).toBe(4500); // 5000 - 500 hint
    expect(timedOut.state.scores.p2).toBe(0); // no pin placed
    expect(timedOut.state.lastReveal?.closestPlayerId).toBe("p1");
    expect(timedOut.state.teamScores.A).toBe(4500);
    expect(timedOut.state.teamScores.B).toBe(0);
  });

  it("defaults to movable Street View road locations only unless onlyMovable is disabled", () => {
    const players = makePlayers(2);
    const movableDefault = atlasDropServerModule.initGame(
      players,
      { ...atlasDropServerModule.defaultSettings, rounds: 10 },
      1000
    );
    expect(movableDefault.deck.every((l) => l.movable)).toBe(true);

    const staticAllowed = atlasDropServerModule.initGame(
      players,
      { ...atlasDropServerModule.defaultSettings, rounds: 10, onlyMovable: false },
      1000
    );
    expect(staticAllowed.deck.length).toBe(10);
  });

  it("defaults to all movable outdoor streets/cities and switches to Famous Places or Highways when modified", () => {
    const players = makePlayers(2);
    const defaultGame = atlasDropServerModule.initGame(
      players,
      { ...atlasDropServerModule.defaultSettings, rounds: 10 },
      1000
    );
    expect(defaultGame.settings.locationPack).toBe("all");
    expect(defaultGame.deck.every((l) => l.movable)).toBe(true);

    const famous = atlasDropServerModule.handleEvent(
      defaultGame,
      "p1",
      "configure_round",
      { locationPack: "famous_places" },
      1500
    );
    expect(famous.changed).toBe(true);
    expect(famous.state.settings.locationPack).toBe("famous_places");
    expect(famous.state.deck.every((l) => (l.category ?? "famous") === "famous")).toBe(true);

    const highways = atlasDropServerModule.handleEvent(
      famous.state,
      "p1",
      "configure_round",
      { locationPack: "roads" },
      1600
    );
    expect(highways.changed).toBe(true);
    expect(highways.state.settings.locationPack).toBe("roads");
    expect(highways.state.deck.every((l) => l.category === "road" && l.movable)).toBe(true);
  });

  it("supports Unlimited timer (0) without auto-expiry and custom round counts (e.g. 15)", () => {
    const players = makePlayers(2);
    const state = atlasDropServerModule.initGame(
      players,
      { ...atlasDropServerModule.defaultSettings, rounds: 15, timePerRound: 0 },
      1000
    );
    expect(state.totalRounds).toBe(15);
    expect(state.deck.length).toBe(15);
    expect(state.roundDeadline).toBeNull();

    const tickLater = atlasDropServerModule.onTick!(state, 99_999_999);
    expect(tickLater.changed).toBe(false);
    expect(tickLater.state.phase).toBe("GUESSING");
  });
});
