import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Compass,
  Globe2,
  Heart,
  MapPin,
  Maximize2,
  Minimize2,
  Music,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  Sparkles,
  Timer,
  Trophy,
  VolumeX,
  X,
} from "lucide-react";
import type { GamePlayProps } from "../../registry/GameRegistry";
import type { GeoPinMarker } from "../geo/WorldGeoMap";
import { AtlasTileMap } from "./AtlasTileMap";
import { LiveStreetCamera } from "./LiveStreetCamera";
import { useSound } from "../../context/SoundContext";
import { useSocket } from "../../context/SocketContext";
import { Confetti } from "../../components/Confetti";

type AtlasRegion =
  | "world"
  | "europe"
  | "asia"
  | "north_america"
  | "south_america"
  | "africa"
  | "oceania";

type AtlasMoveMode = "moving" | "no_move" | "nmpz";

interface AtlasDropView {
  mode: "points" | "hp_duel";
  region?: AtlasRegion;
  moveMode?: AtlasMoveMode;
  difficulty?: "easy" | "medium" | "hard" | "mixed";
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
  hintCircle?: { lat: number; lng: number; radiusKm: number } | null;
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

const REGION_CATALOG: Array<{
  id: AtlasRegion;
  name: string;
  subtitle: string;
  accent: string;
}> = [
  { id: "world", name: "World", subtitle: "All continents & iconic streets", accent: "from-emerald-800/90 to-teal-950/95" },
  { id: "europe", name: "Europe", subtitle: "Capitals, cobblestones & fjords", accent: "from-sky-800/90 to-slate-950/95" },
  { id: "asia", name: "Asia", subtitle: "Megacities, temples & silk roads", accent: "from-amber-800/90 to-stone-950/95" },
  { id: "north_america", name: "North America", subtitle: "Avenues, bays & mountain highways", accent: "from-indigo-800/90 to-slate-950/95" },
  { id: "south_america", name: "South America", subtitle: "Andes peaks & Atlantic barrios", accent: "from-lime-800/90 to-emerald-950/95" },
  { id: "africa", name: "Africa", subtitle: "Highlands, coastal boulevards & medinas", accent: "from-orange-800/90 to-zinc-950/95" },
  { id: "oceania", name: "Oceania", subtitle: "Harbour bridges & southern Alps", accent: "from-cyan-800/90 to-slate-950/95" },
];

const REGION_LABELS: Record<AtlasRegion, string> = {
  world: "World",
  europe: "Europe",
  asia: "Asia",
  north_america: "North America",
  south_america: "South America",
  africa: "Africa",
  oceania: "Oceania",
};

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

/** Synthesizes a soft ambient lofi chord progression locally without external audio dependencies. */
function startAmbientPad(): () => void {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return () => {};
  const ctx = new AudioCtx();
  const master = ctx.createGain();
  master.gain.value = 0.045;
  master.connect(ctx.destination);

  const chords = [
    [220, 261.63, 329.63, 392.0], // Am7
    [174.61, 220, 261.63, 349.23], // Fmaj7
    [196, 246.94, 293.66, 392.0], // G6
    [164.81, 196, 246.94, 329.63], // Em7
  ];

  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 540;
  filter.connect(master);

  let step = 0;
  let activeOscs: OscillatorNode[] = [];

  const playChord = () => {
    const now = ctx.currentTime;
    const notes = chords[step % chords.length];
    step++;
    activeOscs.forEach((o) => {
      try {
        o.stop(now + 0.4);
      } catch {
        // ignore
      }
    });
    activeOscs = notes.map((freq) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.24, now + 0.8);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 3.9);
      osc.connect(gain);
      gain.connect(filter);
      osc.start(now);
      osc.stop(now + 4.0);
      return osc;
    });
  };

  playChord();
  const timer = window.setInterval(playChord, 3800);

  return () => {
    window.clearInterval(timer);
    activeOscs.forEach((o) => {
      try {
        o.stop();
      } catch {
        // ignore
      }
    });
    void ctx.close().catch(() => {});
  };
}

export function AtlasDropPlay({ room, sendAction }: GamePlayProps) {
  const view = room.gameView as AtlasDropView | null;
  const navigate = useNavigate();
  const { backToLobby, leaveRoom } = useSocket();
  const { playSound } = useSound();

  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [shakeLock, setShakeLock] = useState(false);

  // Minimap hover / pin / maximize state matching reference video
  const [mapHovered, setMapHovered] = useState(false);
  const [mapPinned, setMapPinned] = useState(false);
  const [mapMaximized, setMapMaximized] = useState(false);

  // Camera reset + ambient audio + overlays
  const [resetNonce, setResetNonce] = useState(0);
  const [telemetryOpen, setTelemetryOpen] = useState(false);
  const [mapsModalOpen, setMapsModalOpen] = useState(false);
  const [mapSearch, setMapSearch] = useState("");
  const [ambientOn, setAmbientOn] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const lastRoundRef = useRef<number>(0);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    if (!ambientOn) return;
    const stop = startAmbientPad();
    return () => stop();
  }, [ambientOn]);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && stageRef.current) {
        await stageRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!view) return;
    if (view.round !== lastRoundRef.current) {
      lastRoundRef.current = view.round;
      setDraftPin(null);
      setMapMaximized(false);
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

  const currentRegion: AtlasRegion = view.region ?? "world";
  const currentMoveMode: AtlasMoveMode = view.moveMode ?? "moving";
  const isLocked = Boolean(view.myGuess);
  const myHp = view.hp[room.selfId] ?? 5000;
  const isEliminated = view.mode === "hp_duel" && room.players.length > 1 && myHp <= 0;
  const deadline = view.phase === "GUESSING" ? view.roundDeadline : (view.revealDeadline ?? nowMs);
  const secsLeft = Math.max(0, Math.ceil((deadline - nowMs) / 1000));
  const myRevealEntry = view.lastReveal?.guesses.find((g) => g.playerId === room.selfId);
  const highPrecision = Boolean(
    view.phase === "ROUND_REVEAL" && myRevealEntry && myRevealEntry.finalScore >= 4200
  );

  const minimapOpen = mapHovered || mapPinned || mapMaximized;
  const filteredRegions = REGION_CATALOG.filter((r) =>
    `${r.name} ${r.subtitle}`.toLowerCase().includes(mapSearch.trim().toLowerCase())
  );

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

  const handleBack = () => {
    playSound("tap");
    if (isHost) {
      backToLobby();
    } else {
      leaveRoom();
      navigate("/");
    }
  };

  const handleHintClick = () => {
    if (!view.allowHint || view.usedHint || isLocked || isEliminated) return;
    playSound("tap");
    setMapPinned(true);
    void sendAction("reveal_hint");
  };

  const applyMapConfig = (patch: Partial<{ region: AtlasRegion; moveMode: AtlasMoveMode; timePerRound: number }>) => {
    if (!isHost && room.players.length > 1) return;
    playSound("tap");
    void sendAction("configure_round", patch);
  };

  return (
    <div className="ctp-container py-3 space-y-4">
      <Confetti active={highPrecision} />

      {/* Full-Bleed Immersive Camera & Floating HUD Stage */}
      <div
        ref={stageRef}
        className={`relative w-full overflow-hidden border border-[#245734]/70 bg-[#0b0c10] shadow-2xl ${
          isFullscreen
            ? "h-screen rounded-none border-0"
            : "h-[calc(100vh-140px)] min-h-[560px] max-h-[840px] rounded-2xl"
        }`}
      >
        {/* Live Camera (when guessing) or Full Reveal Map (when ROUND_REVEAL) */}
        {view.phase === "GUESSING" ? (
          <LiveStreetCamera
            lat={view.cameraCoords.lat}
            lng={view.cameraCoords.lng}
            round={view.round}
            moveMode={currentMoveMode}
            resetNonce={resetNonce}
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

        {/* Top-Left Title, Red Back Pill, and Purple Return-to-Start */}
        <div className="absolute top-3 left-3 z-20 flex items-center gap-2 pointer-events-none">
          <div className="pointer-events-auto rounded-full bg-black/55 backdrop-blur-md border border-white/15 px-3 py-1 flex items-center gap-1.5 shadow-lg">
            <Globe2 className="w-3.5 h-3.5 text-[#4ade80]" />
            <span className="kn-chromatic text-xs font-extrabold tracking-wide text-white" data-text="ATLAS DROP">
              ATLAS DROP
            </span>
          </div>

          <button
            type="button"
            onClick={handleBack}
            className="pointer-events-auto kn-btn-squish rounded-full bg-[#e03e3e] hover:bg-[#c83232] text-white px-3.5 py-1.5 text-xs font-extrabold inline-flex items-center gap-1 shadow-lg border border-red-300/30 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          {view.phase === "GUESSING" && (
            <button
              type="button"
              onClick={() => {
                playSound("tap");
                setResetNonce((n) => n + 1);
              }}
              title="Return to start point"
              aria-label="Return to start point"
              className="pointer-events-auto kn-btn-squish rounded-full bg-[#5e47d2] hover:bg-[#4c38b8] text-white p-2 shadow-lg border border-purple-300/30 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Top-Right Region Pill + Forest Green Score/Round HUD */}
        <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-2">
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setMapsModalOpen(true);
            }}
            className="kn-btn-squish rounded-full bg-[#144119]/92 hover:bg-[#1a5621] border-2 border-[#245734] text-white px-3.5 py-1 text-xs font-bold inline-flex items-center gap-1.5 shadow-lg transition-colors"
          >
            <span>{REGION_LABELS[currentRegion]}</span>
            <Pencil className="w-3 h-3 text-[#4ade80]" />
          </button>

          <div className="rounded-2xl bg-[#144119]/92 border-2 border-[#245734] px-4 py-2 text-center shadow-[0_8px_24px_rgba(0,0,0,0.45)] min-w-[155px]">
            <div className="flex items-center justify-center gap-2 text-[11px] font-bold text-white/90">
              <span>
                Round #{view.round} / {view.totalRounds}
              </span>
              <span
                className={`inline-flex items-center gap-0.5 font-mono-tabular px-1.5 py-0.5 rounded-full text-[10px] ${
                  secsLeft <= 10
                    ? "bg-red-500/25 text-red-200 animate-pulse"
                    : "bg-black/30 text-[#ffd700]"
                }`}
              >
                <Timer className="w-2.5 h-2.5" />
                {secsLeft}s
              </span>
            </div>
            {view.mode === "hp_duel" ? (
              <div className="mt-0.5 text-lg font-black font-mono-tabular text-rose-300 inline-flex items-center gap-1">
                <Heart className="w-4 h-4 fill-rose-400/30" />
                <span>{myHp} HP</span>
              </div>
            ) : (
              <div className="mt-0.5 text-lg font-black font-mono-tabular text-white inline-flex items-center gap-1">
                <Trophy className="w-3.5 h-3.5 text-[#ffd700]" />
                <span>{view.scores[room.selfId] ?? 0} Points</span>
              </div>
            )}
          </div>
        </div>

        {/* Right-Edge Utility Stack: Fullscreen, Chill Music, Field Clues */}
        {view.phase === "GUESSING" && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 z-20 flex flex-col items-end gap-2">
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              aria-label={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
              className="kn-btn-glass rounded-full p-2.5 text-white bg-black/65 border border-white/20 hover:border-[#4ade80]/60 shadow-lg"
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                playSound("tap");
                setAmbientOn((a) => !a);
              }}
              title={ambientOn ? "Mute Ambient Music" : "Play Chill Ambient Music"}
              aria-label={ambientOn ? "Mute Ambient Music" : "Play Chill Ambient Music"}
              className={`kn-btn-glass rounded-full p-2.5 border shadow-lg ${
                ambientOn
                  ? "bg-[#144119]/90 border-[#4ade80] text-[#4ade80]"
                  : "bg-black/65 border-white/20 text-white"
              }`}
            >
              {ambientOn ? <Music className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                playSound("tap");
                setTelemetryOpen((o) => !o);
              }}
              title="Toggle Field Clues"
              aria-label="Toggle Field Clues"
              className={`kn-btn-glass rounded-full p-2.5 border shadow-lg ${
                telemetryOpen
                  ? "bg-[#144119]/90 border-amber-400 text-amber-300"
                  : "bg-black/65 border-white/20 text-white"
              }`}
            >
              <Compass className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Collapsible Field Clues Drawer (left-of-buttons when toggled) */}
        {view.phase === "GUESSING" && telemetryOpen && (
          <div className="kn-stagger-in kn-aurora absolute top-28 right-14 z-20 w-[270px] rounded-2xl border border-white/20 bg-[#0b1810]/92 backdrop-blur-xl p-3.5 space-y-2 text-xs text-white shadow-2xl">
            <div className="flex items-center justify-between text-[10px] font-mono-tabular text-[#4ade80] uppercase tracking-wider relative z-10">
              <span>{view.telemetry.biome}</span>
              <span>{view.telemetry.elevationM}m</span>
            </div>
            <p className="text-[11px] leading-relaxed text-white/90 relative z-10">{view.telemetry.clue1}</p>
            <p className="text-[11px] leading-relaxed text-white/75 relative z-10">{view.telemetry.clue2}</p>
            {view.telemetry.hint && (
              <div className="rounded-xl border border-blue-400/40 bg-blue-500/15 p-2 text-[11px] text-blue-200 relative z-10">
                <strong>Region Hint:</strong> {view.telemetry.hint}
              </div>
            )}
          </div>
        )}

        {/* Bottom-Right Hover-to-Expand Minimap + Pin + Maximize + Guess / Hint Row */}
        {view.phase === "GUESSING" && (
          <div
            onMouseEnter={() => setMapHovered(true)}
            onMouseLeave={() => setMapHovered(false)}
            className={`absolute bottom-3 right-3 z-20 flex flex-col transition-all duration-300 ease-out ${
              mapMaximized
                ? "w-[calc(100%-24px)] sm:w-[740px] opacity-100"
                : minimapOpen
                  ? "w-[calc(100%-24px)] sm:w-[540px] opacity-100"
                  : "w-[250px] sm:w-[275px] opacity-85 hover:opacity-100"
            }`}
          >
            {/* Top-left floating Expand + Pin controls above map */}
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setMapMaximized((m) => !m)}
                  title={mapMaximized ? "Restore map size" : "Maximize map"}
                  aria-label={mapMaximized ? "Restore map size" : "Maximize map"}
                  className="rounded-lg bg-[#0d6e63]/95 hover:bg-[#118779] border border-white/25 text-white p-1.5 shadow-md transition-colors"
                >
                  {mapMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => setMapPinned((p) => !p)}
                  title={mapPinned ? "Unpin map (auto-shrink on mouse leave)" : "Pin map open"}
                  aria-label={mapPinned ? "Unpin map" : "Pin map open"}
                  className={`rounded-lg border text-white p-1.5 shadow-md transition-colors ${
                    mapPinned
                      ? "bg-[#228b3b] border-[#4ade80]"
                      : "bg-[#0d6e63]/95 hover:bg-[#118779] border-white/25"
                  }`}
                >
                  {mapPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                </button>
              </div>

              {draftPin && !isLocked && (
                <span className="rounded-full bg-black/75 border border-white/20 px-2.5 py-0.5 text-[10px] font-mono-tabular text-amber-300 shadow">
                  <MapPin className="w-2.5 h-2.5 inline mr-1" />
                  {draftPin.lat.toFixed(1)}°, {draftPin.lng.toFixed(1)}°
                </span>
              )}
            </div>

            <div className="rounded-xl overflow-hidden border-2 border-white/20 bg-[#121318]/90 shadow-2xl">
              <AtlasTileMap
                interactive={!isLocked && !isEliminated}
                selectedPin={view.myGuess ?? draftPin}
                hintCircle={view.hintCircle ?? null}
                onSelectPin={(coords) => {
                  playSound("tap");
                  setDraftPin(coords);
                }}
                heightClass={
                  mapMaximized
                    ? "h-[310px] sm:h-[410px]"
                    : minimapOpen
                      ? "h-[235px] sm:h-[310px]"
                      : "h-[145px] sm:h-[165px]"
                }
                resizeKey={`${minimapOpen}-${mapMaximized}-${view.round}`}
                className="!rounded-none !border-0"
              />
            </div>

            {/* Bottom Row: Guess + Hint Buttons */}
            {!isLocked && !isEliminated ? (
              <div className="flex items-center gap-2 mt-2">
                <button
                  type="button"
                  onClick={() => void handleLock()}
                  disabled={submitting}
                  className={`flex-1 rounded-xl min-h-[40px] py-2 px-4 text-sm font-extrabold tracking-wide transition-all border ${
                    draftPin
                      ? "kn-btn-push kn-btn-squish bg-gradient-to-r from-[#228b3b] to-[#166534] text-white border-[#4ade80]/60 shadow-[0_8px_20px_rgba(34,139,59,0.45)]"
                      : "bg-[#242731]/85 text-white/55 border-white/15 hover:bg-[#2b2f3c]"
                  } ${shakeLock ? "kn-shake" : ""}`}
                >
                  {submitting ? "Guessing..." : "Guess"}
                </button>

                {view.allowHint && (
                  <button
                    type="button"
                    onClick={handleHintClick}
                    disabled={view.usedHint}
                    title={view.usedHint ? "Hint active on map (-400 pts)" : "Show region hint circle on map (-400 pts)"}
                    className={`rounded-xl min-h-[40px] px-4 py-2 text-sm font-extrabold border inline-flex items-center gap-1.5 transition-all ${
                      view.usedHint
                        ? "bg-blue-600/80 border-blue-300/60 text-white cursor-default"
                        : "kn-btn-squish bg-[#1d5e2a] hover:bg-[#247a35] text-white border-[#4ade80]/40 shadow-lg"
                    }`}
                  >
                    {view.usedHint ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5 text-[#ffd700]" />}
                    <span>Hint</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-2 rounded-xl bg-[#144119]/90 border border-[#4ade80]/50 px-3 py-2 text-center text-xs font-bold text-[#4ade80]">
                {isEliminated ? "Eliminated · Spectating round" : "Guess locked · Waiting for players..."}
              </div>
            )}
          </div>
        )}

        {/* Maps & Modes Selection Modal (World ✎) */}
        {mapsModalOpen && (
          <div className="absolute inset-0 z-40 bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-6">
            <div className="kn-stagger-in w-full max-w-3xl max-h-full overflow-y-auto rounded-2xl border-2 border-[#245734] bg-[#0a2111]/96 text-white shadow-2xl p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2">
                    <Globe2 className="w-5 h-5 text-[#4ade80]" />
                    <span>Explore Maps & Game Modes</span>
                  </h2>
                  <p className="text-xs text-white/70">
                    {isHost || room.players.length <= 1
                      ? "Selecting a region or mode starts Round 1 with fresh coordinates."
                      : "Only the room host can change map & movement settings."}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setMapsModalOpen(false)}
                  className="kn-btn-squish rounded-full bg-[#e03e3e] hover:bg-[#c83232] text-white px-4 py-1.5 text-xs font-extrabold inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Close</span>
                </button>
              </div>

              {/* Search & Controls Row */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div className="relative">
                  <Search className="w-4 h-4 text-white/50 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={mapSearch}
                    onChange={(e) => setMapSearch(e.target.value)}
                    placeholder="Search regions..."
                    className="w-full rounded-xl bg-black/45 border border-white/15 pl-9 pr-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-[#4ade80]"
                  />
                </div>

                {/* Movement Mode */}
                <div className="flex items-center gap-1 rounded-xl bg-black/40 border border-white/15 p-1">
                  {(
                    [
                      { id: "moving", label: "Moving" },
                      { id: "no_move", label: "No Move" },
                      { id: "nmpz", label: "NMPZ" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!isHost && room.players.length > 1}
                      onClick={() => applyMapConfig({ moveMode: m.id })}
                      className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold transition-colors ${
                        currentMoveMode === m.id
                          ? "bg-[#228b3b] text-white"
                          : "text-white/70 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {/* Timer Presets */}
                <div className="flex items-center gap-1 rounded-xl bg-black/40 border border-white/15 p-1">
                  {[35, 60, 90, 120].map((secs) => (
                    <button
                      key={secs}
                      type="button"
                      disabled={!isHost && room.players.length > 1}
                      onClick={() => applyMapConfig({ timePerRound: secs })}
                      className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold font-mono-tabular transition-colors ${
                        view.timePerRound === secs
                          ? "bg-[#5e47d2] text-white"
                          : "text-white/70 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      {secs}s
                    </button>
                  ))}
                </div>
              </div>

              {/* Region Cards Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {filteredRegions.map((reg) => {
                  const active = currentRegion === reg.id;
                  return (
                    <button
                      key={reg.id}
                      type="button"
                      disabled={!isHost && room.players.length > 1}
                      onClick={() => {
                        applyMapConfig({ region: reg.id });
                        setMapsModalOpen(false);
                      }}
                      className={`kn-btn-shine text-left rounded-xl p-3.5 border-2 bg-gradient-to-br ${reg.accent} transition-all ${
                        active
                          ? "border-[#4ade80] shadow-[0_0_20px_rgba(74,222,128,0.3)]"
                          : "border-white/15 hover:border-white/40"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-black text-white">{reg.name}</span>
                        {active && (
                          <span className="rounded-full bg-[#4ade80] text-[#052e16] px-2 py-0.5 text-[10px] font-extrabold">
                            Active
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-white/75">{reg.subtitle}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Bottom Floating Round Reveal Overlay */}
        {view.phase === "ROUND_REVEAL" && view.lastReveal && (
          <div className="absolute bottom-3 left-3 right-3 z-20 rounded-2xl border border-white/20 bg-[#0b1b10]/94 backdrop-blur-xl p-4 text-white shadow-2xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#ffd700] font-bold">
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
                      ? "border-[#4ade80]/70 bg-[#144119]/60"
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
                    <div className="text-xs font-mono-tabular font-extrabold text-[#4ade80]">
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
