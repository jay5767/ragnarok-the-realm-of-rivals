import { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Heart,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Sparkles,
  Timer,
  Trophy,
} from "lucide-react";
import type { GamePlayProps } from "../../registry/GameRegistry";
import type { GeoPinMarker } from "../geo/WorldGeoMap";
import { AtlasTileMap } from "./AtlasTileMap";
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
  const [mapExpanded, setMapExpanded] = useState(false);
  const [telemetryOpen, setTelemetryOpen] = useState(false);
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
      setMapExpanded(false);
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
    <div className="ctp-container py-3 space-y-4">
      <Confetti active={highPrecision} />

      {/* Full-Bleed Immersive Camera & Floating HUD Stage */}
      <div className="relative w-full h-[calc(100vh-170px)] min-h-[540px] max-h-[780px] rounded-2xl overflow-hidden border border-[var(--border)] bg-[#0b0c10] shadow-2xl">
        {/* Live Camera (when guessing) or Full Reveal Map (when ROUND_REVEAL) */}
        {view.phase === "GUESSING" ? (
          <LiveStreetCamera
            lat={view.cameraCoords.lat}
            lng={view.cameraCoords.lng}
            round={view.round}
          />
        ) : (
          <div className="w-full h-full bg-[#0e0e10] p-3">
            <AtlasTileMap
              interactive={false}
              selectedPin={view.myGuess}
              targetPin={
                view.lastReveal
                  ? {
                      lat: view.lastReveal.target.lat,
                      lng: view.lastReveal.target.lng,
                      label: `${view.lastReveal.target.name}, ${view.lastReveal.target.country}`,
                    }
                  : null
              }
              revealPins={revealPins}
              heightClass="h-full"
              resizeKey={view.phase}
            />
          </div>
        )}

        {/* Top-Left Floating HUD */}
        <div className="absolute top-12 left-3 z-20 flex flex-wrap items-center gap-2 pointer-events-none">
          <div className="pointer-events-auto rounded-full bg-black/70 backdrop-blur-md border border-white/15 px-3.5 py-1.5 flex items-center gap-2.5 shadow-lg">
            <span
              className="kn-chromatic text-xs font-extrabold tracking-wide kn-shimmer-text"
              data-text="ATLAS DROP"
            >
              ATLAS DROP
            </span>
            <span className="text-[11px] font-mono-tabular text-amber-300 font-bold">
              R{view.round}/{view.totalRounds}
            </span>
          </div>

          <div className="kn-glow-pulse pointer-events-auto rounded-full px-3 py-1 text-xs font-mono-tabular font-bold inline-flex items-center gap-1.5 bg-black/80">
            <Timer className="w-3.5 h-3.5" />
            <span>{secsLeft}s</span>
          </div>

          {view.mode === "hp_duel" ? (
            <div className="pointer-events-auto rounded-full px-3 py-1 text-xs font-mono-tabular font-bold inline-flex items-center gap-1.5 border border-rose-500/45 bg-black/75 text-rose-300">
              <Heart className="w-3.5 h-3.5" />
              <span>{myHp} HP</span>
            </div>
          ) : (
            <div className="pointer-events-auto rounded-full px-3 py-1 text-xs font-mono-tabular font-bold inline-flex items-center gap-1.5 border border-emerald-500/45 bg-black/75 text-emerald-300">
              <Trophy className="w-3.5 h-3.5" />
              <span>{view.scores[room.selfId] ?? 0} pts</span>
            </div>
          )}
        </div>

        {/* Top-Right Telemetry & Hint Drawer (Guessing) */}
        {view.phase === "GUESSING" && (
          <div className="absolute top-12 right-3 z-20 flex flex-col items-end gap-2 max-w-[300px]">
            <button
              type="button"
              onClick={() => setTelemetryOpen((o) => !o)}
              className="kn-btn-glass rounded-full px-3.5 py-1.5 text-xs font-bold text-white inline-flex items-center gap-1.5"
            >
              <Compass className="w-3.5 h-3.5 text-amber-400" />
              <span>Field Clues</span>
              {telemetryOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {telemetryOpen && (
              <div className="kn-stagger-in kn-aurora rounded-2xl border border-white/15 bg-[#121318]/92 backdrop-blur-xl p-3.5 space-y-2.5 text-xs text-white shadow-2xl w-full">
                <div className="flex items-center justify-between text-[10px] font-mono-tabular text-amber-300 uppercase tracking-wider relative z-10">
                  <span>{view.telemetry.biome}</span>
                  <span>{view.telemetry.elevationM}m</span>
                </div>
                <p className="text-[11px] leading-relaxed text-white/90 relative z-10">{view.telemetry.clue1}</p>
                <p className="text-[11px] leading-relaxed text-white/75 relative z-10">{view.telemetry.clue2}</p>
                {view.telemetry.hint ? (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/15 p-2 text-[11px] text-amber-200 relative z-10">
                    <strong>Hint:</strong> {view.telemetry.hint}
                  </div>
                ) : (
                  view.allowHint &&
                  !isLocked &&
                  !isEliminated && (
                    <button
                      type="button"
                      onClick={() => {
                        playSound("tap");
                        void sendAction("reveal_hint");
                      }}
                      className="kn-btn-beam w-full relative z-10"
                    >
                      <span className="w-full justify-center !py-1.5 !text-[11px]">
                        <Sparkles className="w-3 h-3 text-amber-400" />
                        <span>Reveal Hint (-400 pts)</span>
                      </span>
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        )}

        {/* Bottom-Right Floating Expandable Minimap + Lock Pin (Guessing) */}
        {view.phase === "GUESSING" && (
          <div
            className={`absolute bottom-3 right-3 z-20 rounded-2xl border border-white/20 bg-[#121318]/92 backdrop-blur-xl p-2.5 shadow-2xl transition-all duration-300 ${
              mapExpanded
                ? "w-[calc(100%-24px)] sm:w-[520px]"
                : "w-[260px] sm:w-[320px]"
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-1.5 px-1">
              <span className="text-[11px] font-semibold text-white/85 inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 text-amber-400" />
                {isLocked
                  ? "Pin Locked"
                  : draftPin
                    ? `${draftPin.lat.toFixed(1)}°, ${draftPin.lng.toFixed(1)}°`
                    : "Drop Pin on Atlas"}
              </span>
              <button
                type="button"
                onClick={() => setMapExpanded((e) => !e)}
                aria-label={mapExpanded ? "Shrink map" : "Expand map"}
                className="p-1 rounded-lg text-white/75 hover:text-white hover:bg-white/10"
              >
                {mapExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </button>
            </div>

            <AtlasTileMap
              interactive={!isLocked && !isEliminated}
              selectedPin={view.myGuess ?? draftPin}
              onSelectPin={(coords) => {
                playSound("tap");
                setDraftPin(coords);
              }}
              heightClass={mapExpanded ? "h-[240px] sm:h-[310px]" : "h-[145px] sm:h-[175px]"}
              resizeKey={mapExpanded}
            />

            {!isLocked && !isEliminated && (
              <button
                type="button"
                onClick={() => void handleLock()}
                disabled={submitting}
                className={`kn-btn-push kn-btn-squish w-full mt-2 !min-h-[38px] !py-1.5 !text-xs ${
                  shakeLock ? "kn-shake" : ""
                }`}
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>{submitting ? "Locking..." : "Guess / Lock In Pin"}</span>
              </button>
            )}
          </div>
        )}

        {/* Bottom Floating Round Reveal Overlay */}
        {view.phase === "ROUND_REVEAL" && view.lastReveal && (
          <div className="absolute bottom-3 left-3 right-3 z-20 rounded-2xl border border-white/20 bg-[#121318]/92 backdrop-blur-xl p-4 text-white shadow-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-amber-400 font-bold">
                  Target Location
                </div>
                <h3 className="text-base sm:text-lg font-extrabold">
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
                  className="kn-btn-shine !min-h-[38px] !py-1.5 !px-4 !text-xs"
                >
                  <span>{view.round >= view.totalRounds ? "Finish Match" : "Next Round"}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {view.lastReveal.guesses.map((g, idx) => (
                <div
                  key={g.playerId}
                  className={`kn-stagger-in rounded-xl border p-2.5 flex items-center justify-between gap-2 ${
                    g.playerId === room.selfId
                      ? "border-amber-500/60 bg-amber-500/15"
                      : "border-white/15 bg-white/5"
                  }`}
                  style={{ animationDelay: `${idx * 75}ms` }}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold truncate">
                      #{idx + 1} {g.nickname}
                    </div>
                    <div className="text-[10px] font-mono-tabular text-white/65">
                      {g.distanceKm.toLocaleString()} km
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-mono-tabular font-extrabold text-emerald-400">
                      +{g.finalScore}
                    </div>
                    {g.damageTaken > 0 && (
                      <div className="text-[10px] font-mono-tabular text-rose-400">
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
  );
}
