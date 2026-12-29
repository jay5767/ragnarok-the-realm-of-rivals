import { useEffect, useMemo, useRef, useState } from "react";
import { Compass, Heart, MapPin, Mountain, Navigation, Sparkles, Timer, Trophy } from "lucide-react";
import type { GamePlayProps } from "../../registry/GameRegistry";
import { WorldGeoMap, type GeoPinMarker } from "../geo/WorldGeoMap";
import { LiveStreetCamera } from "./LiveStreetCamera";
import { useSound } from "../../context/SoundContext";
import { Confetti } from "../../components/Confetti";

interface AtlasDropView {
  mode: "points" | "hp_duel";
  phase: "GUESSING" | "ROUND_REVEAL";
  round: number;
  totalRounds: number;
  timePerRound: number;
  roundDeadline: number;
  revealDeadline: number | null;
  allowHint: boolean;
  lockedPlayerIds: string[];
  myGuess: { lat: number; lng: number; lockedAt: number } | null;
  usedHint: boolean;
  scores: Record<string, number>;
  hp: Record<string, number>;
  cameraCoords: { lat: number; lng: number };
  telemetry: {
    biome: string;
    elevationM: number;
    hemisphere: string;
    clue1: string;
    clue2: string;
    hint: string | null;
  };
  lastReveal: {
    round: number;
    target: {
      name: string;
      country: string;
      continent: string;
      lat: number;
      lng: number;
    };
    guesses: Array<{
      playerId: string;
      nickname: string;
      lat: number;
      lng: number;
      distanceKm: number;
      baseScore: number;
      hintPenalty: number;
      finalScore: number;
      damageTaken: number;
    }>;
  } | null;
}

function SplitRevealText({ text, className = "" }: { text: string; className?: string }) {
  return (
    <span className={`inline-flex flex-wrap overflow-hidden ${className}`}>
      {Array.from(text).map((ch, idx) => (
        <span
          key={`${idx}-${ch}`}
          className="kn-split-char"
          style={{ animationDelay: `${Math.min(idx * 28, 600)}ms` }}
        >
          {ch === " " ? "\u00A0" : ch}
        </span>
      ))}
    </span>
  );
}

export function AtlasDropPlay({ room, sendAction }: GamePlayProps) {
  const view = room.gameView as AtlasDropView | null;
  const { playSound } = useSound();
  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [shakeLock, setShakeLock] = useState(false);
  const lastRoundRef = useRef<number>(0);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!view) return;
    if (view.round !== lastRoundRef.current) {
      lastRoundRef.current = view.round;
      setDraftPin(null);
    }
  }, [view]);

  const selfPlayer = room.players.find((p) => p.id === room.selfId);
  const isHost = Boolean(selfPlayer?.isHost);

  const revealPins = useMemo<GeoPinMarker[]>(() => {
    if (!view || view.phase !== "ROUND_REVEAL" || !view.lastReveal) return [];
    return view.lastReveal.guesses.map((g) => ({
      id: g.playerId,
      nickname: g.nickname,
      lat: g.lat,
      lng: g.lng,
      distanceKm: g.distanceKm,
      isSelf: g.playerId === room.selfId,
    }));
  }, [view, room.selfId]);

  if (!view) return null;

  const isLocked = Boolean(view.myGuess);
  const myHp = view.hp[room.selfId] ?? 5000;
  const isEliminated = view.mode === "hp_duel" && room.players.length > 1 && myHp <= 0;

  const deadline = view.phase === "GUESSING" ? view.roundDeadline : (view.revealDeadline ?? nowMs);
  const secsLeft = Math.max(0, Math.ceil((deadline - nowMs) / 1000));
  const myRevealEntry = view.lastReveal?.guesses.find((g) => g.playerId === room.selfId);
  const highPrecision = Boolean(view.phase === "ROUND_REVEAL" && myRevealEntry && myRevealEntry.finalScore >= 4200);

  const handleLock = async () => {
    if (isLocked || isEliminated || submitting) return;
    if (!draftPin) {
      playSound("error");
      setShakeLock(true);
      window.setTimeout(() => setShakeLock(false), 480);
      return;
    }
    setSubmitting(true);
    playSound("success");
    await sendAction("lock_pin", draftPin);
    setSubmitting(false);
  };

  return (
    <div className="ctp-container py-5 space-y-5">
      <Confetti active={highPrecision} />

      {/* Top Kinetic Header Bar */}
      <div className="kn-aurora rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 relative z-10">
          <div className="flex items-center gap-2">
            <span
              className="kn-chromatic text-lg font-extrabold tracking-tight kn-shimmer-text"
              data-text="ATLAS DROP"
            >
              ATLAS DROP
            </span>
            <span className="text-[11px] font-mono-tabular px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/35">
              Round {view.round}/{view.totalRounds}
            </span>
            <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]">
              {view.mode === "hp_duel" ? "HP Duel" : "Classic Points"}
            </span>
          </div>
          <p className="text-xs text-[var(--muted)]">
            {view.phase === "GUESSING"
              ? `${view.lockedPlayerIds.length}/${room.players.length} pins locked`
              : "Target revealed — geodesic distances calculated"}
          </p>
        </div>

        <div className="flex items-center gap-2.5 relative z-10">
          <div className="kn-glow-pulse rounded-full px-3.5 py-1.5 text-xs font-mono-tabular font-bold inline-flex items-center gap-1.5 bg-[#141417]">
            <Timer className="w-3.5 h-3.5" />
            <span>{secsLeft}s</span>
          </div>
          {view.mode === "hp_duel" ? (
            <div className="rounded-full px-3.5 py-1.5 text-xs font-mono-tabular font-bold inline-flex items-center gap-1.5 border border-rose-500/40 bg-rose-500/15 text-rose-300">
              <Heart className="w-3.5 h-3.5" />
              <span>{myHp} HP</span>
            </div>
          ) : (
            <div className="rounded-full px-3.5 py-1.5 text-xs font-mono-tabular font-bold inline-flex items-center gap-1.5 border border-emerald-500/40 bg-emerald-500/15 text-emerald-300">
              <Trophy className="w-3.5 h-3.5" />
              <span>{view.scores[room.selfId] ?? 0} pts</span>
            </div>
          )}
        </div>
      </div>

      {/* Live 360 / Ground Recon Camera */}
      <LiveStreetCamera
        lat={view.cameraCoords.lat}
        lng={view.cameraCoords.lng}
        round={view.round}
      />

      {/* Telemetry & Clues Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <div className="lg:col-span-4 space-y-3">
          <div className="kn-card-lift rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span
                className="kn-glitch text-xs font-mono-tabular uppercase tracking-wider text-amber-400 font-bold"
                data-text="Field Telemetry"
              >
                Field Telemetry
              </span>
              <span className="text-[11px] font-mono-tabular text-[var(--muted)]">
                {view.telemetry.hemisphere}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5">
                <span className="text-[10px] uppercase tracking-wider text-[var(--muted)] flex items-center gap-1">
                  <Compass className="w-3 h-3 text-amber-400" /> Biome
                </span>
                <p className="font-semibold mt-0.5 leading-snug">{view.telemetry.biome}</p>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5">
                <span className="text-[10px] uppercase tracking-wider text-[var(--muted)] flex items-center gap-1">
                  <Mountain className="w-3 h-3 text-sky-400" /> Elevation
                </span>
                <p className="font-mono-tabular font-semibold mt-0.5">{view.telemetry.elevationM} m</p>
              </div>
            </div>

            <div className="space-y-2 text-xs leading-relaxed">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400 block mb-1">
                  Visual Recon
                </span>
                <p>{view.telemetry.clue1}</p>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400 block mb-1">
                  Cultural &amp; Terrain Signal
                </span>
                <p>{view.telemetry.clue2}</p>
              </div>
            </div>

            {view.telemetry.hint ? (
              <div className="kn-stagger-in rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                <span className="font-bold text-amber-300">Hint: </span>
                <span>{view.telemetry.hint}</span>
              </div>
            ) : (
              view.phase === "GUESSING" &&
              view.allowHint &&
              !isLocked &&
              !isEliminated && (
                <button
                  type="button"
                  onClick={() => {
                    playSound("tap");
                    void sendAction("reveal_hint");
                  }}
                  className="kn-btn-beam w-full"
                >
                  <span className="w-full justify-center">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                    <span>Reveal Region Hint (-400 pts)</span>
                  </span>
                </button>
              )
            )}
          </div>

          {/* Live Standings / HP Bars */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
              Explorers ({room.players.length})
            </h3>
            <div className="space-y-2">
              {room.players.map((p) => {
                const locked = view.lockedPlayerIds.includes(p.id);
                const hp = view.hp[p.id] ?? 5000;
                const score = view.scores[p.id] ?? 0;
                const pct = view.mode === "hp_duel" ? Math.max(0, Math.min(100, (hp / 5000) * 100)) : 100;
                return (
                  <div key={p.id} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold truncate">
                        {p.nickname}
                        {p.id === room.selfId ? " (You)" : ""}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-[var(--muted)]">
                        {view.mode === "hp_duel" ? `${hp} HP` : `${score} pts`}
                        {view.phase === "GUESSING" && locked ? " · Locked" : ""}
                      </span>
                    </div>
                    {view.mode === "hp_duel" && (
                      <div className="h-1.5 rounded-full bg-[var(--bg)] overflow-hidden border border-[var(--border)]">
                        <div
                          className="kn-elastic-bar h-full rounded-full bg-gradient-to-r from-rose-500 to-amber-400"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Interactive Atlas + Action Controls */}
        <div className="lg:col-span-8 space-y-4">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 space-y-3">
            <WorldGeoMap
              interactive={view.phase === "GUESSING" && !isLocked && !isEliminated}
              selectedPin={view.myGuess ?? draftPin}
              onSelectPin={(coords) => {
                playSound("tap");
                setDraftPin(coords);
              }}
              targetPin={
                view.phase === "ROUND_REVEAL" && view.lastReveal
                  ? {
                      lat: view.lastReveal.target.lat,
                      lng: view.lastReveal.target.lng,
                      label: `${view.lastReveal.target.name}, ${view.lastReveal.target.country}`,
                    }
                  : null
              }
              revealPins={revealPins}
              heightClass="h-[320px] sm:h-[410px]"
            />

            {view.phase === "GUESSING" && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="text-xs text-[var(--muted)] inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-amber-400" />
                  {isEliminated ? (
                    <span>You were eliminated — watching remaining explorers.</span>
                  ) : isLocked ? (
                    <span className="text-emerald-400 font-semibold">
                      Pin locked! Waiting for other explorers...
                    </span>
                  ) : draftPin ? (
                    <span className="font-mono-tabular">
                      Pin: {draftPin.lat.toFixed(2)}°, {draftPin.lng.toFixed(2)}°
                    </span>
                  ) : (
                    <span>Click or tap the map to place your pin</span>
                  )}
                </div>

                {!isLocked && !isEliminated && (
                  <button
                    type="button"
                    onClick={() => void handleLock()}
                    disabled={submitting}
                    className={`kn-btn-push kn-btn-squish ${shakeLock ? "kn-shake" : ""}`}
                  >
                    <Navigation className="w-4 h-4" />
                    <span>{submitting ? "Locking..." : "Lock In Pin"}</span>
                  </button>
                )}
              </div>
            )}

            {view.phase === "ROUND_REVEAL" && view.lastReveal && (
              <div className="space-y-4 pt-2 border-t border-[var(--border)]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-amber-400 font-bold">
                      Target Location
                    </div>
                    <h3 className="text-lg font-extrabold">
                      <SplitRevealText
                        text={`${view.lastReveal.target.name} · ${view.lastReveal.target.country}`}
                      />
                    </h3>
                  </div>

                  {isHost && (
                    <button
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        void sendAction("next_round");
                      }}
                      className="kn-btn-shine"
                    >
                      <span>{view.round >= view.totalRounds ? "Finish Match" : "Next Round"}</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {view.lastReveal.guesses.map((g, idx) => (
                    <div
                      key={g.playerId}
                      className={`kn-stagger-in kn-card-lift rounded-xl border p-3 flex items-center justify-between gap-3 ${
                        g.playerId === room.selfId
                          ? "border-amber-500/50 bg-amber-500/10"
                          : "border-[var(--border)] bg-[var(--bg)]"
                      }`}
                      style={{ animationDelay: `${idx * 75}ms` }}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold truncate">
                          #{idx + 1} {g.nickname}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[var(--muted)]">
                          {g.distanceKm.toLocaleString()} km away
                          {g.hintPenalty > 0 ? ` (-${g.hintPenalty} hint)` : ""}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-mono-tabular font-extrabold text-emerald-400">
                          +{g.finalScore}
                        </div>
                        {g.damageTaken > 0 && (
                          <div className="text-[11px] font-mono-tabular text-rose-400">
                            -{g.damageTaken} HP
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
