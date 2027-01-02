import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Globe2,
  Heart,
  LogOut,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Music2,
  Pencil,
  Pin,
  PinOff,
  RotateCcw,
  Search,
  SkipForward,
  Sparkles,
  Timer,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { GamePlayProps } from "../../registry/GameRegistry";
import type { GeoPinMarker } from "../geo/WorldGeoMap";
import { AtlasTileMap } from "./AtlasTileMap";
import { preloadWorldMapTiles } from "./atlasPreload";
import { LiveStreetCamera } from "./LiveStreetCamera";
import { WorldAtlasChatBox } from "./WorldAtlasChatBox";
import { useSound } from "../../context/SoundContext";
import { useSocket } from "../../context/SocketContext";
import { useToast } from "../../components/Toast";
import { Confetti } from "../../components/Confetti";
import { DefaultCommentIcon } from "../../components/ReactionStageOverlay";
import { getCommentTheme } from "../../utils/defaultComments";

type AtlasRegion =
  | "world"
  | "europe"
  | "asia"
  | "north_america"
  | "south_america"
  | "africa"
  | "oceania";

type AtlasMoveMode = "moving" | "no_move" | "nmpz";
type AtlasMode = "points" | "hp_duel" | "team_2v2";
type AtlasLocationPack = "roads" | "famous_places" | "all";

interface AtlasDropView {
  roundId: string;
  mode: AtlasMode;
  region?: AtlasRegion;
  countryFilter?: string | null;
  moveMode?: AtlasMoveMode;
  locationPack?: AtlasLocationPack;
  onlyMovable?: boolean;
  difficulty?: "easy" | "medium" | "hard" | "mixed";
  phase: "GUESSING" | "ROUND_REVEAL";
  round: number;
  totalRounds: number;
  timePerRound: number;
  roundDeadline: number | null;
  revealDeadline: number | null;
  allowHint: boolean;
  lockedPlayerIds: string[];
  myGuess: { lat: number; lng: number; lockedAt: number } | null;
  usedHint: boolean;
  hintCircle?: { lat: number; lng: number; radiusKm: number } | null;
  scores: Record<string, number>;
  hp: Record<string, number>;
  teams?: Record<string, "A" | "B">;
  teamScores?: { A: number; B: number };
  cameraCoords: { lat: number; lng: number };
  telemetry: {
    biome: string;
    elevationM: number;
    hemisphere: string;
    continent?: string | null;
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
    closestPlayerId?: string | null;
    closestNickname?: string | null;
    closestDistanceKm?: number | null;
    teamRoundPoints?: { A: number; B: number };
    guesses: Array<{
      playerId: string;
      nickname: string;
      team?: "A" | "B";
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

const ATLAS_MUSIC_TRACKS = [
  { id: "midnight", title: "Midnight Lo-Fi", src: "/sounds/atlas-music-1.mp3" },
  { id: "skyline", title: "Skyline Piano", src: "/sounds/atlas-music-2.mp3" },
] as const;

const ATLAS_MUSIC_ON_KEY = "ragnarok-atlas-music-on";
const ATLAS_MUSIC_TRACK_KEY = "ragnarok-atlas-music-track";

export function AtlasDropPlay({ room, sendAction }: GamePlayProps) {
  const view = room.gameView as AtlasDropView | null;
  const navigate = useNavigate();
  const { backToLobby, leaveRoom, reactions } = useSocket();
  const { playSound, soundOn, toggleSound, sfxVolume } = useSound();
  const { showToast } = useToast();

  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(null);
  const [pinTooltipVisible, setPinTooltipVisible] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [lastPostResult, setLastPostResult] = useState<{
    distance_km: number;
    points: number;
    total_score: number;
    hint_penalty?: number;
  } | null>(null);

  // Viewport sizing for exact 240x180 desktop / 160x120 mobile corner map
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1280,
    h: typeof window !== "undefined" ? window.innerHeight : 800,
  }));

  // Corner minimap states
  const [mapCollapsed, setMapCollapsed] = useState(false);
  const [mapHovered, setMapHovered] = useState(false);
  const [mapPinned, setMapPinned] = useState(false);
  const [mapMaximized, setMapMaximized] = useState(false);
  const [mapDragging, setMapDragging] = useState(false);
  const [mapRestoreNonce, setMapRestoreNonce] = useState(0);

  // Controls & modals
  const [compassNonce, setCompassNonce] = useState(0);
  const [resetNonce, setResetNonce] = useState(0);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [mapsModalOpen, setMapsModalOpen] = useState(false);
  const [mapSearch, setMapSearch] = useState("");
  const [musicEnabled, setMusicEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem(ATLAS_MUSIC_ON_KEY) !== "off";
  });
  const [musicTrackIdx, setMusicTrackIdx] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    const raw = Number(localStorage.getItem(ATLAS_MUSIC_TRACK_KEY));
    return raw === 1 ? 1 : 0;
  });
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Session mute & reactions visibility
  const [mutedPlayerIds, setMutedPlayerIds] = useState<Set<string>>(() => new Set());
  const [reactionsOff, setReactionsOff] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const musicAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastRoundRef = useRef<number>(0);
  const autoSubmittedRoundRef = useRef<number>(0);

  useEffect(() => {
    void preloadWorldMapTiles();
    const onResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  useEffect(() => {
    const track = ATLAS_MUSIC_TRACKS[musicTrackIdx] ?? ATLAS_MUSIC_TRACKS[0];
    if (!musicAudioRef.current) {
      const audio = new Audio(track.src);
      audio.loop = true;
      audio.preload = "auto";
      musicAudioRef.current = audio;
    }
    const audio = musicAudioRef.current;
    const targetPath = track.src;
    if (!audio.src.endsWith(targetPath)) {
      audio.pause();
      audio.src = targetPath;
      audio.currentTime = 0;
    }
    audio.volume = Math.max(0.05, Math.min(0.75, 0.36 * sfxVolume));

    if (!musicEnabled || !soundOn) {
      audio.pause();
      return;
    }

    const tryPlay = () => {
      void audio.play().catch(() => {});
    };
    tryPlay();

    const onGesture = () => {
      if (musicEnabled && soundOn && audio.paused) {
        tryPlay();
      }
    };
    window.addEventListener("pointerdown", onGesture, { passive: true });
    window.addEventListener("keydown", onGesture, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onGesture);
      window.removeEventListener("keydown", onGesture);
    };
  }, [musicEnabled, musicTrackIdx, soundOn, sfxVolume]);

  useEffect(() => {
    return () => {
      if (musicAudioRef.current) {
        musicAudioRef.current.pause();
        musicAudioRef.current.src = "";
        musicAudioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 200);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!view) return;
    if (view.round !== lastRoundRef.current) {
      lastRoundRef.current = view.round;
      autoSubmittedRoundRef.current = 0;
      setDraftPin(null);
      setPinTooltipVisible(false);
      setLastPostResult(null);
      setMapMaximized(false);
      setMapHovered(false);
    }
  }, [view]);

  const selfPlayer = room.players.find((p) => p.id === room.selfId);
  const isHost = Boolean(selfPlayer?.isHost);

  const revealPins = useMemo<GeoPinMarker[]>(() => {
    if (!view || view.phase !== "ROUND_REVEAL" || !view.lastReveal) return [];
    return view.lastReveal.guesses
      .filter((g) => g.baseScore > 0 || g.lat !== 0 || g.lng !== 0)
      .map((g) => ({
        id: g.playerId,
        nickname: g.nickname,
        lat: g.lat,
        lng: g.lng,
        distanceKm: g.distanceKm,
        isSelf: g.playerId === room.selfId,
      }));
  }, [view, room.selfId]);

  const isLocked = Boolean(view?.myGuess);
  const myHp = view ? (view.hp[room.selfId] ?? 5000) : 5000;
  const isEliminated = Boolean(view && view.mode === "hp_duel" && room.players.length > 1 && myHp <= 0);
  const isUnlimitedTimer = Boolean(view && view.phase === "GUESSING" && (view.timePerRound === 0 || view.roundDeadline === null));
  const deadline = view
    ? view.phase === "GUESSING"
      ? view.roundDeadline
      : (view.revealDeadline ?? nowMs)
    : nowMs;
  const secsLeft = isUnlimitedTimer || deadline === null ? null : Math.max(0, Math.ceil((deadline - nowMs) / 1000));

  const submitGuessCoords = async (coords: { lat: number; lng: number }) => {
    if (!view || isLocked || isEliminated || submitting) return;
    setSubmitting(true);
    setPinTooltipVisible(false);
    try {
      const res = await fetch("/guess", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lat: coords.lat,
          lng: coords.lng,
          round_id: view.roundId,
          player_id: room.selfId,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          distance_km: number;
          points: number;
          total_score: number;
          hint_penalty?: number;
        };
        setLastPostResult(data);
        playSound("success");
      } else {
        await sendAction("lock_pin", coords);
      }
    } catch {
      await sendAction("lock_pin", coords);
    } finally {
      setSubmitting(false);
    }
  };

  // Auto-submit current pin when timer reaches 0 (skip when Unlimited)
  useEffect(() => {
    if (!view || view.phase !== "GUESSING" || secsLeft === null) return;
    if (secsLeft <= 0 && !isLocked && !isEliminated && !submitting) {
      if (autoSubmittedRoundRef.current === view.round) return;
      autoSubmittedRoundRef.current = view.round;
      if (draftPin) {
        void submitGuessCoords(draftPin);
      }
    }
  }, [secsLeft, view, isLocked, isEliminated, submitting, draftPin]);

  if (!view) return null;

  const isMobile = viewport.w < 600;
  const currentRegion: AtlasRegion = view.region ?? "world";
  const currentMoveMode: AtlasMoveMode = view.moveMode ?? "moving";
  const myTotalScore = lastPostResult?.total_score ?? (view.scores[room.selfId] ?? 0);
  const myRevealEntry = view.lastReveal?.guesses.find((g) => g.playerId === room.selfId);
  const highPrecision = Boolean(
    view.phase === "ROUND_REVEAL" && myRevealEntry && myRevealEntry.finalScore >= 4200
  );

  // Explicit pixel dimensions matching Spec 3 (240x180 desktop, 160x120 mobile <600px) with safety caps so right controls never collide
  const mapExpanded = !isMobile && (mapHovered || mapPinned) && !mapMaximized;
  const mapWidthPx = mapMaximized
    ? isMobile
      ? Math.max(240, viewport.w - 32)
      : Math.min(760, Math.max(260, viewport.w - 310))
    : mapExpanded
      ? isMobile
        ? Math.max(220, viewport.w - 32)
        : Math.min(560, Math.max(240, viewport.w - 310))
      : isMobile
        ? 160
        : 240;
  const mapHeightPx = mapMaximized
    ? Math.min(520, Math.max(220, viewport.h - 200))
    : mapExpanded
      ? Math.min(360, Math.max(190, viewport.h - 250))
      : isMobile
        ? 120
        : 180;

  const filteredRegions = REGION_CATALOG.filter((r) =>
    `${r.name} ${r.subtitle}`.toLowerCase().includes(mapSearch.trim().toLowerCase())
  );

  // Active non-muted reactions shown above sender's name for 2 seconds
  const activeSenderReactions = new Map<string, { nickname: string; emoji: string; id: string }>();
  if (!reactionsOff) {
    for (const r of reactions) {
      if (mutedPlayerIds.has(r.playerId)) continue;
      activeSenderReactions.set(r.playerId, { id: r.id, nickname: r.nickname, emoji: r.emoji });
    }
  }

  const toggleFullscreen = async () => {
    playSound("tap");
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

  const toggleAudioMute = () => {
    toggleSound();
  };

  const handleToggleMusic = () => {
    playSound("tap");
    const next = !musicEnabled;
    setMusicEnabled(next);
    localStorage.setItem(ATLAS_MUSIC_ON_KEY, next ? "on" : "off");
    if (next && !soundOn) {
      toggleSound();
    }
    showToast(next ? `Music On · ${ATLAS_MUSIC_TRACKS[musicTrackIdx]?.title}` : "Music turned off", "info");
  };

  const handleCycleMusic = () => {
    playSound("tap");
    const nextIdx = (musicTrackIdx + 1) % ATLAS_MUSIC_TRACKS.length;
    setMusicTrackIdx(nextIdx);
    localStorage.setItem(ATLAS_MUSIC_TRACK_KEY, String(nextIdx));
    if (!musicEnabled) {
      setMusicEnabled(true);
      localStorage.setItem(ATLAS_MUSIC_ON_KEY, "on");
    }
    if (!soundOn) {
      toggleSound();
    }
    showToast(`Playing: ${ATLAS_MUSIC_TRACKS[nextIdx].title}`, "info");
  };

  const handleSelectPin = (coords: { lat: number; lng: number }) => {
    playSound("tap");
    setDraftPin(coords);
    setPinTooltipVisible(true);
    void sendAction("draft_pin", coords);
  };

  const handleHintClick = () => {
    if (!view.allowHint || view.usedHint || isLocked || isEliminated) return;
    playSound("tap");
    void sendAction("reveal_hint");
  };

  const applyMapConfig = (
    patch: Partial<{
      mode: AtlasMode;
      region: AtlasRegion;
      moveMode: AtlasMoveMode;
      locationPack: AtlasLocationPack;
      onlyMovable: boolean;
      rounds: number;
      timePerRound: number;
    }>
  ) => {
    if (!isHost && room.players.length > 1) return;
    playSound("tap");
    void sendAction("configure_round", patch);
  };

  const handleToggleMutePlayer = (playerId: string) => {
    setMutedPlayerIds((prev) => {
      const next = new Set(prev);
      if (next.has(playerId)) next.delete(playerId);
      else next.add(playerId);
      return next;
    });
  };

  return (
    <div
      ref={stageRef}
      data-testid="atlas-fullscreen-stage"
      className="fixed inset-0 z-30 w-screen h-[100dvh] overflow-hidden bg-[#0b0c10] select-none"
    >
      <Confetti active={highPrecision} />

      {/* Full-Bleed Street View OR Full Zoomable Reveal Map (isolated z-10 so HUD stays cleanly above!) */}
      <div className="relative z-[10] isolate w-full h-full">
        {view.phase === "GUESSING" ? (
          <LiveStreetCamera
            lat={view.cameraCoords.lat}
            lng={view.cameraCoords.lng}
            round={view.round}
            moveMode={currentMoveMode}
            roadsOnly={view.onlyMovable !== false}
            compassNonce={compassNonce}
            resetNonce={resetNonce}
          />
        ) : (
          <div className="w-full h-full bg-[#0b0c10] pt-14 pb-[84px]">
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
              resizeKey={`${view.phase}-${view.round}`}
              className="!rounded-none !border-0"
            />
          </div>
        )}
      </div>

      {/* Top-Left: Leave Button (with confirmation) + Return to Start + Music Controls + Brand */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-3 left-3 z-[1100] flex flex-wrap items-center gap-1.5 sm:gap-2 max-w-[calc(100vw-205px)] sm:max-w-[calc(100vw-240px)]"
      >
        <div className="hidden md:inline-flex items-center gap-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/15 px-3 py-1 shadow-lg">
          <Globe2 className="w-3.5 h-3.5 text-[#4ade80]" />
          <span className="kn-chromatic text-xs font-black tracking-wide text-white" data-text="WORLD ATLAS">
            WORLD ATLAS
          </span>
        </div>

        <button
          type="button"
          onClick={() => {
            playSound("tap");
            setLeaveConfirmOpen(true);
          }}
          data-testid="atlas-leave-btn"
          className="kn-btn-squish inline-flex items-center gap-1.5 min-h-[34px] rounded-full bg-[#e03e3e] hover:bg-[#c83232] text-white px-3.5 py-1 text-xs font-extrabold shadow-lg border border-red-300/35 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>Leave</span>
        </button>

        {view.phase === "GUESSING" && (
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setResetNonce((n) => n + 1);
            }}
            title="Return to starting point"
            aria-label="Return to starting point"
            className="kn-btn-glass kn-btn-squish rounded-full bg-[#144119]/92 hover:bg-[#1c5924] text-white p-2 shadow-lg border border-[#4ade80]/50"
          >
            <RotateCcw className="w-3.5 h-3.5 text-[#4ade80]" />
          </button>
        )}

        {/* Music On/Off + Change Track Pill */}
        <div className="inline-flex items-center rounded-full bg-black/75 backdrop-blur-md border border-white/20 shadow-lg overflow-hidden">
          <button
            type="button"
            onClick={handleToggleMusic}
            data-testid="atlas-music-toggle"
            title={musicEnabled && soundOn ? "Turn music off" : "Turn music on"}
            aria-label={musicEnabled && soundOn ? "Turn music off" : "Turn music on"}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-extrabold transition-colors cursor-pointer ${
              musicEnabled && soundOn
                ? "bg-[#144119]/90 text-[#4ade80] hover:bg-[#1c5924]"
                : "text-white/65 hover:text-white hover:bg-white/10"
            }`}
          >
            {musicEnabled && soundOn ? (
              <Music2 className="w-3.5 h-3.5 animate-pulse" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-rose-300" />
            )}
            <span className="hidden sm:inline">{musicEnabled && soundOn ? "Music On" : "Music Off"}</span>
          </button>
          <button
            type="button"
            onClick={handleCycleMusic}
            data-testid="atlas-music-switch"
            title={`Switch track (current: ${ATLAS_MUSIC_TRACKS[musicTrackIdx]?.title})`}
            aria-label="Switch music track"
            className="inline-flex items-center gap-1 border-l border-white/15 px-2.5 py-1.5 text-[11px] font-bold text-white/90 hover:text-[#4ade80] hover:bg-white/10 transition-colors cursor-pointer"
          >
            <SkipForward className="w-3 h-3 text-[#4ade80]" />
            <span className="max-w-[82px] sm:max-w-[116px] truncate">
              {ATLAS_MUSIC_TRACKS[musicTrackIdx]?.title}
            </span>
          </button>
        </div>

        {view.telemetry.continent && (
          <div className="kn-stagger-in rounded-full bg-[#144119]/95 border border-[#4ade80]/60 px-3 py-1 text-xs font-bold text-white shadow-lg">
            Continent: <span className="text-[#4ade80]">{view.telemetry.continent}</span>
          </div>
        )}
      </div>

      {/* Reactions Floating Above Sender's Name (2 seconds) */}
      {activeSenderReactions.size > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none absolute top-14 left-3 z-[1100] flex flex-wrap gap-2 max-w-[320px]"
        >
          {Array.from(activeSenderReactions.entries()).map(([pid, item]) => {
            const theme = getCommentTheme(item.emoji);
            return (
              <div key={`${pid}-${item.id}`} className="kn-stagger-in flex flex-col items-start gap-0.5">
                <div
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border shadow-lg text-xs font-extrabold ${theme.pillClasses}`}
                >
                  <DefaultCommentIcon label={item.emoji} className="w-3 h-3" />
                  <span>{item.emoji}</span>
                </div>
                <span className="rounded-md bg-black/80 border border-white/15 px-2 py-0.5 text-[10px] font-bold text-white">
                  {item.nickname}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Top-Right: Round X / 5, Score, Timer, and World/Maps Pill */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-3 right-3 z-[1100] flex flex-col items-end gap-1.5"
      >
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              playSound("tap");
              setMapsModalOpen(true);
            }}
            className="kn-btn-squish inline-flex items-center gap-1.5 min-h-[30px] rounded-full bg-[#0a2312]/92 hover:bg-[#144119] border border-[#4ade80]/65 text-white px-3 py-1 text-xs font-extrabold shadow-lg backdrop-blur-md cursor-pointer"
          >
            <Globe2 className="w-3.5 h-3.5 text-[#4ade80]" />
            <span>{view.countryFilter || REGION_LABELS[currentRegion]}</span>
            <Pencil className="w-3 h-3 text-[#4ade80]" />
          </button>

          <button
            type="button"
            onClick={() => navigate("/maps")}
            className="kn-btn-squish inline-flex items-center gap-1.5 min-h-[30px] rounded-full bg-[#09120e]/92 hover:bg-[#144119] border border-white/35 text-white px-2.5 py-1 text-xs font-extrabold shadow-lg backdrop-blur-md cursor-pointer"
          >
            <MapIcon className="w-3 h-3 text-[#4ade80]" />
            <span>Maps</span>
          </button>
        </div>

        <div
          data-testid="atlas-round-badge"
          className="kn-aurora rounded-2xl bg-[#144119]/95 border-2 border-[#245734] px-3.5 py-2 text-right shadow-xl min-w-[172px]"
        >
          <div className="relative z-10 flex items-center justify-between gap-3 text-[11px] font-bold text-white/95">
            <span>
              Round {view.round} / {view.totalRounds}
            </span>
            <span
              data-testid="atlas-timer"
              className={`inline-flex items-center gap-1 font-mono-tabular px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                secsLeft !== null && secsLeft <= 10
                  ? "bg-red-500/35 text-red-200 animate-pulse"
                  : "kn-glow-pulse bg-black/35 !text-[#4ade80] !border-[#4ade80]/50"
              }`}
            >
              <Timer className="w-3 h-3" />
              {secsLeft === null ? "∞" : `${secsLeft}s`}
            </span>
          </div>

          {view.mode === "hp_duel" ? (
            <div className="relative z-10 mt-0.5 text-base font-black font-mono-tabular text-rose-300 inline-flex items-center gap-1">
              <Heart className="w-3.5 h-3.5 fill-rose-400/30" />
              <span>{myHp} HP</span>
            </div>
          ) : (
            <div
              data-testid="atlas-total-score"
              className="relative z-10 mt-0.5 text-base font-black font-mono-tabular text-white inline-flex items-center gap-1.5"
            >
              <Trophy className="w-3.5 h-3.5 text-[#ffd700]" />
              <span>{myTotalScore.toLocaleString()}</span>
              <span className="text-[10px] font-semibold text-white/60">
                / {(view.totalRounds * 5000).toLocaleString()}
              </span>
            </div>
          )}

          {view.mode === "team_2v2" && view.teamScores && (
            <div className="relative z-10 mt-1 pt-1 border-t border-white/15 flex items-center justify-between gap-2 text-[10px] font-bold">
              <span className="text-emerald-300">Alpha: {view.teamScores.A}</span>
              <span className="text-sky-300">Bravo: {view.teamScores.B}</span>
            </div>
          )}
        </div>
      </div>

      {/* Right Side Street View Controls: Expand, Mute, Compass (cleanly positioned below Round badge at top-[132px], zero collision with expanded minimap!) */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute right-3 top-[132px] z-[1100] flex flex-col items-center gap-2"
      >
        <button
          type="button"
          onClick={() => void toggleFullscreen()}
          title={isFullscreen ? "Exit Fullscreen" : "Expand Fullscreen"}
          aria-label={isFullscreen ? "Exit Fullscreen" : "Expand Fullscreen"}
          data-testid="atlas-expand-btn"
          className="kn-btn-glass kn-btn-squish rounded-full w-10 h-10 bg-black/75 hover:bg-[#144119] border border-white/25 hover:border-[#4ade80] text-white flex items-center justify-center shadow-xl"
        >
          {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={toggleAudioMute}
          title={soundOn ? "Mute Audio" : "Unmute Audio"}
          aria-label={soundOn ? "Mute Audio" : "Unmute Audio"}
          data-testid="atlas-mute-btn"
          className={`kn-btn-glass kn-btn-squish rounded-full w-10 h-10 border flex items-center justify-center shadow-xl ${
            !soundOn
              ? "bg-rose-950/90 border-rose-400/60 text-rose-200"
              : "bg-black/75 hover:bg-[#144119] border-white/25 hover:border-[#4ade80] text-white"
          }`}
        >
          {!soundOn ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={() => {
            playSound("tap");
            setCompassNonce((n) => n + 1);
            showToast("Compass reset to North", "info");
          }}
          title="Reset compass to North"
          aria-label="Compass"
          data-testid="atlas-compass-btn"
          className="kn-btn-glass kn-btn-squish rounded-full w-10 h-10 bg-black/75 hover:bg-[#144119] border border-white/25 hover:border-[#4ade80] text-[#4ade80] flex items-center justify-center shadow-xl"
        >
          <Compass className="w-4 h-4" />
        </button>
      </div>

      {/* Results Panel (5s overlay card at z-[1100] cleanly positioned top-center so Guess/Hint & reveal map stay uncovered) */}
      {view.phase === "ROUND_REVEAL" && view.lastReveal && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          data-testid="atlas-results-panel"
          className="absolute top-14 left-1/2 -translate-x-1/2 z-[1100] w-[calc(100vw-24px)] max-w-lg"
        >
          <div className="kn-stagger-in kn-aurora rounded-2xl border-2 border-[#245734] bg-[#0b1b10]/94 backdrop-blur-xl p-3.5 text-white shadow-2xl space-y-2.5">
          <div className="relative z-10 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-mono-tabular uppercase tracking-wider text-[#4ade80] font-bold">
                Round {view.lastReveal.round} Result · Next round in {secsLeft}s
              </div>
              <h3 className="text-sm sm:text-base font-black truncate">
                {view.lastReveal.target.name} · {view.lastReveal.target.country}
              </h3>
            </div>

            {isHost && (
              <button
                type="button"
                onClick={() => void sendAction("next_round")}
                className="kn-btn-shine kn-btn-squish shrink-0 !rounded-xl !min-h-[34px] !bg-none !bg-[#1d5e2a] hover:!bg-[#247a35] border border-[#4ade80]/50 !px-3.5 !py-1 !text-xs font-extrabold text-white"
              >
                {view.round >= view.totalRounds ? "Finish" : "Next"}
              </button>
            )}
          </div>

          {myRevealEntry && (
            <div className="relative z-10 rounded-xl bg-black/45 border border-[#4ade80]/35 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="text-white/75">Distance: </span>
                <strong className="font-mono-tabular text-white">
                  {myRevealEntry.distanceKm.toLocaleString()} km
                </strong>
              </div>
              <div className="flex items-center gap-2">
                {myRevealEntry.hintPenalty > 0 && (
                  <span className="text-[11px] font-bold text-amber-300">-500 pts (hint used)</span>
                )}
                <span className="font-mono-tabular font-black text-[#4ade80]">
                  +{myRevealEntry.finalScore.toLocaleString()} pts
                </span>
              </div>
            </div>
          )}

          {view.lastReveal.closestNickname && (
            <div className="relative z-10 text-[11px] text-emerald-300 font-bold flex items-center gap-1.5">
              <Trophy className="w-3.5 h-3.5 text-[#ffd700]" />
              <span>
                Closest: {view.lastReveal.closestNickname} (
                {view.lastReveal.closestDistanceKm?.toLocaleString()} km)
              </span>
            </div>
          )}

          {view.lastReveal.guesses.length > 1 && (
            <div className="relative z-10 grid grid-cols-2 gap-1.5 max-h-24 overflow-y-auto">
              {view.lastReveal.guesses.map((g, idx) => (
                <div
                  key={g.playerId}
                  className={`rounded-lg px-2 py-1 text-[11px] flex items-center justify-between gap-1 border ${
                    g.playerId === room.selfId
                      ? "border-[#4ade80]/60 bg-[#144119]/60"
                      : "border-white/10 bg-white/5"
                  }`}
                >
                  <span className="truncate font-semibold">
                    #{idx + 1} {g.nickname}
                  </span>
                  <span className="font-mono-tabular text-[#4ade80] font-bold shrink-0">
                    +{g.finalScore}
                  </span>
                </div>
              ))}
            </div>
          )}
          </div>
        </div>
      )}

      {/* Corner Guess Map (bottom-8 sm:right-14 right-3 keeps Google Street View controls & watermark clear!) */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onMouseEnter={() => setMapHovered(true)}
        onMouseLeave={() => {
          if (!mapDragging) setMapHovered(false);
        }}
        className={`absolute bottom-8 right-3 sm:right-14 z-[1100] flex flex-col items-end transition-opacity duration-200 ${
          mapExpanded || mapMaximized || mapPinned || mapDragging ? "opacity-100" : "opacity-85 hover:opacity-100"
        }`}
      >
        {view.phase === "GUESSING" && mapCollapsed ? (
          <button
            type="button"
            onClick={() => {
              setMapCollapsed(false);
              setMapRestoreNonce((n) => n + 1);
            }}
            data-testid="atlas-map-tab"
            className="rounded-xl bg-[#144119]/95 hover:bg-[#1c5924] border-2 border-[#245734] text-white px-3.5 py-2 text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xl cursor-pointer mb-2"
          >
            <MapPin className="w-3.5 h-3.5 text-[#4ade80]" />
            <span>Map</span>
            <ChevronUp className="w-3.5 h-3.5" />
          </button>
        ) : (
          view.phase === "GUESSING" && (
            <div className="flex flex-col items-end mb-2">
              {/* Top-left above map: Collapse Chevron, Expand, Pin */}
              <div className="w-full flex items-center justify-between gap-1.5 mb-1">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setMapCollapsed(true)}
                    title="Collapse map"
                    aria-label="Collapse map"
                    data-testid="atlas-map-collapse-btn"
                    className="rounded-lg bg-[#0d6e63]/95 hover:bg-[#118779] border border-white/25 text-white p-1.5 shadow cursor-pointer"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMapMaximized((m) => !m);
                      setMapRestoreNonce((n) => n + 1);
                    }}
                    title={mapMaximized ? "Restore map size" : "Expand map"}
                    aria-label={mapMaximized ? "Restore map size" : "Expand map"}
                    className="rounded-lg bg-[#0d6e63]/95 hover:bg-[#118779] border border-white/25 text-white p-1.5 shadow cursor-pointer"
                  >
                    {mapMaximized ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMapPinned((p) => !p);
                      setMapRestoreNonce((n) => n + 1);
                    }}
                    title={mapPinned ? "Unpin map" : "Pin map open"}
                    aria-label={mapPinned ? "Unpin map" : "Pin map open"}
                    className={`rounded-lg border text-white p-1.5 shadow cursor-pointer ${
                      mapPinned
                        ? "bg-[#1d5e2a] border-[#4ade80]"
                        : "bg-[#0d6e63]/95 hover:bg-[#118779] border-white/25"
                    }`}
                  >
                    {mapPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {draftPin && !isLocked && (
                  <span className="rounded-full bg-black/80 border border-white/20 px-2 py-0.5 text-[10px] font-mono-tabular text-[#4ade80]">
                    {draftPin.lat.toFixed(1)}°, {draftPin.lng.toFixed(1)}°
                  </span>
                )}
              </div>

              <AtlasTileMap
                interactive={!isLocked && !isEliminated}
                selectedPin={view.myGuess ?? draftPin}
                hintCircle={view.hintCircle ?? null}
                onSelectPin={handleSelectPin}
                onDragStateChange={setMapDragging}
                widthPx={mapWidthPx}
                heightPx={mapHeightPx}
                resizeKey={`${mapWidthPx}-${mapHeightPx}-${mapRestoreNonce}-${view.round}`}
                showResetButton
              />
            </div>
          )
        )}

        {/* Guess + Hint Action Row (always uncovered even during Results!) */}
        <div
          style={{ width: `${Math.max(mapWidthPx, isMobile ? 160 : 240)}px` }}
          className="relative flex items-center gap-1.5"
        >
          {pinTooltipVisible && draftPin && !isLocked && view.phase === "GUESSING" && (
            <div
              role="tooltip"
              className="absolute bottom-full left-0 mb-1.5 rounded-lg bg-[#0b1b10]/95 border border-[#4ade80]/70 px-2.5 py-1 text-[10px] font-bold text-[#4ade80] shadow-lg whitespace-nowrap pointer-events-none"
            >
              Pin placed, press Guess to lock it in.
            </div>
          )}

          <button
            type="button"
            disabled={!draftPin || submitting || isLocked || isEliminated || view.phase !== "GUESSING"}
            onClick={() => draftPin && void submitGuessCoords(draftPin)}
            data-testid="atlas-guess-btn"
            className={`flex-1 rounded-xl min-h-[38px] py-1.5 px-3 text-xs sm:text-sm font-extrabold border transition-all ${
              draftPin && !isLocked && view.phase === "GUESSING"
                ? "kn-btn-shine kn-btn-squish !min-h-[38px] !rounded-xl !bg-none bg-[#1d5e2a] hover:bg-[#247a35] text-white border-[#4ade80]/60 shadow-lg cursor-pointer"
                : "bg-[#242731]/80 text-white/45 border-white/15 cursor-not-allowed"
            }`}
          >
            {isLocked
              ? "Locked"
              : submitting
                ? "Sending..."
                : "Guess"}
          </button>

          {view.allowHint && (
            <button
              type="button"
              disabled={view.usedHint || isLocked || isEliminated || view.phase !== "GUESSING"}
              onClick={handleHintClick}
              data-testid="atlas-hint-btn"
              title={view.usedHint ? "Hint used (-500 pts)" : "Reveal continent (-500 pts)"}
              className={`rounded-xl min-h-[38px] px-3 py-1.5 text-xs sm:text-sm font-extrabold border inline-flex items-center gap-1 transition-all ${
                view.usedHint
                  ? "bg-black/60 border-white/15 text-white/45 cursor-not-allowed"
                  : "kn-btn-squish bg-[#1d5e2a] hover:bg-[#247a35] text-white border-[#4ade80]/50 shadow-lg cursor-pointer"
              }`}
            >
              {view.usedHint ? (
                <Check className="w-3.5 h-3.5" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#ffd700]" />
              )}
              <span>Hint</span>
            </button>
          )}
        </div>
      </div>

      {/* Bottom-Left Live Table Chat Box (inside full-screen game, never covers Guess/Hint/Map) */}
      <WorldAtlasChatBox
        room={room}
        mutedIds={mutedPlayerIds}
        onToggleMutePlayer={handleToggleMutePlayer}
        reactionsOff={reactionsOff}
        onToggleReactionsOff={() => setReactionsOff((o) => !o)}
      />

      {/* Leave Confirmation Dialog */}
      {leaveConfirmOpen && (
        <div className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border-2 border-[#245734] bg-[#0a2111] text-white p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-black">Leave World Atlas Round?</h3>
            <p className="text-xs text-white/75">
              {isHost
                ? "Return the room back to the lobby?"
                : "Leave the current room and return home?"}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLeaveConfirmOpen(false)}
                className="rounded-xl bg-white/10 hover:bg-white/20 px-4 py-2 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setLeaveConfirmOpen(false);
                  if (isHost) {
                    void backToLobby();
                  } else {
                    void leaveRoom();
                    navigate("/");
                  }
                }}
                className="rounded-xl bg-[#e03e3e] hover:bg-[#c83232] text-white px-4 py-2 text-xs font-extrabold cursor-pointer"
              >
                Leave
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Maps & Game Modes Modal */}
      {mapsModalOpen && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed inset-0 z-[1200] bg-black/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
        >
          <div className="w-full max-w-3xl max-h-full overflow-y-auto rounded-2xl border-2 border-[#245734] bg-[#0a2111]/96 text-white shadow-2xl p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2">
                  <Globe2 className="w-5 h-5 text-[#4ade80]" />
                  <span>Explore Maps & Game Modes</span>
                </h2>
                <p className="text-xs text-white/70">
                  {isHost || room.players.length <= 1
                    ? "Switch continent, movement rule, timer, or 2v2 team mode."
                    : "Only the room host can change map & movement settings."}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setMapsModalOpen(false)}
                className="rounded-full bg-[#e03e3e] hover:bg-[#c83232] text-white px-4 py-1.5 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            </div>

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

              <div className="flex items-center gap-1 rounded-xl bg-black/40 border border-white/15 p-1">
                {(
                  [
                    { id: "points", label: "Classic" },
                    { id: "team_2v2", label: "2v2 Teams" },
                    { id: "hp_duel", label: "HP Duel" },
                  ] as const
                ).map((gm) => (
                  <button
                    key={gm.id}
                    type="button"
                    disabled={!isHost && room.players.length > 1}
                    onClick={() => applyMapConfig({ mode: gm.id })}
                    className={`flex-1 rounded-lg py-1.5 text-[11px] font-bold transition-colors inline-flex items-center justify-center gap-1 ${
                      view.mode === gm.id
                        ? "bg-[#228b3b] text-white"
                        : "text-white/70 hover:text-white hover:bg-white/10"
                    }`}
                  >
                    {gm.id === "team_2v2" && <Users className="w-3 h-3" />}
                    <span>{gm.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs">
                <span className="font-bold text-white">Rounds</span>
                <div className="flex items-center gap-1 flex-wrap">
                  {[3, 5, 7, 10, 15, 20].map((rCount) => (
                    <button
                      key={rCount}
                      type="button"
                      disabled={!isHost && room.players.length > 1}
                      onClick={() => applyMapConfig({ rounds: rCount })}
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold border transition-colors cursor-pointer ${
                        view.totalRounds === rCount
                          ? "bg-[#228b3b] border-[#4ade80]/60 text-white"
                          : "bg-black/30 border-white/15 text-white/75 hover:text-white"
                      }`}
                    >
                      {rCount}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={1}
                    max={25}
                    aria-label="Custom rounds"
                    disabled={!isHost && room.players.length > 1}
                    value={view.totalRounds}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(25, Number(e.target.value) || 5));
                      applyMapConfig({ rounds: val });
                    }}
                    className="w-12 rounded-lg bg-black/50 border border-white/20 px-1.5 py-1 text-[11px] font-bold text-center text-white focus:outline-none focus:border-[#4ade80]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs">
                <span className="font-bold text-white">Timer</span>
                <select
                  aria-label="Round Timer"
                  disabled={!isHost && room.players.length > 1}
                  value={String(view.timePerRound)}
                  onChange={(e) => applyMapConfig({ timePerRound: Number(e.target.value) })}
                  className="rounded-lg bg-[#0b1c10] border border-white/20 px-2.5 py-1 text-[11px] font-bold text-white focus:outline-none focus:border-[#4ade80] cursor-pointer"
                >
                  <option value="42">42s (Blitz)</option>
                  <option value="60">60s (1 min)</option>
                  <option value="90">90s (1.5 min)</option>
                  <option value="120">120s (2 min · Default)</option>
                  <option value="180">180s (3 min)</option>
                  <option value="300">300s (5 min)</option>
                  <option value="600">600s (10 min)</option>
                  <option value="0">∞ Unlimited</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs">
              <div>
                <span className="font-bold text-white">Location Pack: </span>
                <span className="text-white/70">
                  {(view.locationPack ?? "all") === "famous_places"
                    ? "Famous Places & Landmarks"
                    : (view.locationPack ?? "all") === "roads"
                      ? "Highways & Scenic Roads"
                      : "Outdoor Streets & Cities (Default — No Buildings)"}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    { id: "all", label: "All Streets" },
                    { id: "famous_places", label: "Famous Places" },
                    { id: "roads", label: "Highways" },
                  ] as const
                ).map((pack) => (
                  <button
                    key={pack.id}
                    type="button"
                    disabled={!isHost && room.players.length > 1}
                    onClick={() => applyMapConfig({ locationPack: pack.id })}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border transition-colors cursor-pointer ${
                      (view.locationPack ?? "all") === pack.id
                        ? "bg-[#228b3b] border-[#4ade80]/60 text-white"
                        : "bg-black/30 border-white/15 text-white/75 hover:text-white"
                    }`}
                  >
                    {pack.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-xs">
              <div>
                <span className="font-bold text-white">Location Coverage: </span>
                <span className="text-white/70">
                  {view.onlyMovable !== false
                    ? "Movable Street View Roads Only (Default)"
                    : "All Spots (Includes Static Landmarks & Trekkers)"}
                </span>
              </div>
              <button
                type="button"
                disabled={!isHost && room.players.length > 1}
                onClick={() => applyMapConfig({ onlyMovable: view.onlyMovable === false })}
                className={`rounded-lg px-3 py-1 text-[11px] font-bold border transition-colors cursor-pointer ${
                  view.onlyMovable !== false
                    ? "bg-[#228b3b] border-[#4ade80]/60 text-white"
                    : "bg-amber-500/20 border-amber-400/50 text-amber-200"
                }`}
              >
                {view.onlyMovable !== false ? "Movable Only: ON" : "Static Spots: INCLUDED"}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
              {filteredRegions.map((reg) => {
                const active = currentRegion === reg.id && !view.countryFilter;
                return (
                  <button
                    key={reg.id}
                    type="button"
                    disabled={!isHost && room.players.length > 1}
                    onClick={() => {
                      applyMapConfig({ region: reg.id });
                      setMapsModalOpen(false);
                    }}
                    className={`text-left rounded-xl p-3.5 border-2 bg-gradient-to-br ${reg.accent} transition-all ${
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
    </div>
  );
}
