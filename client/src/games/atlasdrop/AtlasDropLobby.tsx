import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Award,
  CalendarDays,
  Check,
  Compass,
  Copy,
  Flag,
  Globe2,
  HelpCircle,
  Link as LinkIcon,
  LogIn,
  LogOut,
  Map as MapIcon,
  Play,
  Shield,
  Sparkles,
  Timer,
  Trophy,
  UserPlus,
  Users,
  Zap,
} from "lucide-react";
import type { GameMeta, RoomSnapshot } from "@ctp/shared";
import { copyToClipboard } from "../../utils/clipboard";
import { useToast } from "../../components/Toast";
import { useSound } from "../../context/SoundContext";
import { PlayerAvatar } from "../../components/PlayerAvatar";
import { HelixLoader } from "../../components/HelixLoader";
import { preloadMapsConfig, preloadWorldMapTiles } from "./atlasPreload";

interface AtlasDropLobbyProps {
  room: RoomSnapshot;
  currentGame: GameMeta;
  isHost: boolean;
  startDisabledReason: string | null;
  onStart: () => void;
  onUpdateSettings: (patch: Record<string, unknown>) => Promise<void>;
  onLeave: () => void;
  onOpenHowTo: () => void;
  onSwitchGame: (gameId: string) => Promise<void>;
}

const REGIONS = [
  { id: "world", label: "World" },
  { id: "europe", label: "Europe" },
  { id: "asia", label: "Asia" },
  { id: "north_america", label: "North America" },
  { id: "south_america", label: "South America" },
  { id: "africa", label: "Africa" },
  { id: "oceania", label: "Oceania" },
] as const;

const MOVE_MODES = [
  { id: "moving", label: "Moving" },
  { id: "no_move", label: "No Move" },
  { id: "nmpz", label: "NMPZ" },
] as const;

function KineticHeading({ text }: { text: string }) {
  return (
    <span className="inline-flex flex-wrap overflow-hidden">
      {Array.from(text).map((ch, idx) => (
        <span
          key={`${idx}-${ch}`}
          className="kn-split-char"
          style={{ animationDelay: `${Math.min(idx * 30, 500)}ms` }}
        >
          {ch === " " ? "\u00A0" : ch}
        </span>
      ))}
    </span>
  );
}

export function AtlasDropLobby({
  room,
  currentGame,
  isHost,
  startDisabledReason,
  onStart,
  onUpdateSettings,
  onLeave,
  onOpenHowTo,
  onSwitchGame,
}: AtlasDropLobbyProps) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { playSound } = useSound();
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [switchOpen, setSwitchOpen] = useState(false);

  useEffect(() => {
    void preloadWorldMapTiles();
    void preloadMapsConfig();
  }, []);

  const mode = String(room.settings.mode || "points");
  const region = String(room.settings.region || "world");
  const moveMode = String(room.settings.moveMode || "moving");
  const locationPack = String(room.settings.locationPack || "all");
  const difficulty = String(room.settings.difficulty || "mixed");
  const rounds = Number(room.settings.rounds ?? 5);
  const timePerRound = Number(room.settings.timePerRound ?? 120);
  const allowHint = room.settings.allowHint !== false;
  const onlyMovable = room.settings.onlyMovable !== false;
  const inviteUrl = `${window.location.origin}/r/${room.code}`;

  const handleCopy = async (value: string, type: "code" | "link") => {
    playSound("tap");
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopied(type);
      showToast(type === "code" ? "Room code copied" : "Invite link copied", "success");
      window.setTimeout(() => setCopied(null), 1500);
    }
  };

  return (
    <div className="relative min-h-[calc(100vh-64px)] w-full overflow-hidden bg-[#07140b] text-white">
      {/* Full-bleed atmospheric Street View / Atlas backdrop + WorldGuessr deep emerald gradient */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-cover bg-center scale-105 opacity-55"
        style={{ backgroundImage: "url('/images/games/atlas-drop.jpg')" }}
      />
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(100deg, rgba(10, 48, 18, 0.96) 0%, rgba(11, 34, 17, 0.88) 42%, rgba(8, 13, 18, 0.72) 100%)",
        }}
      />

      <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: WorldGuessr-style Vertical Forest Menu with 123 / Eclipse / Kinetics Effects */}
        <div className="lg:col-span-5 space-y-5 kn-stagger-in">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full bg-[#144119]/90 border border-[#4ade80]/35 px-3 py-1 text-[11px] font-bold tracking-wider uppercase text-[#4ade80]">
              <Globe2 className="w-3.5 h-3.5" />
              <span className="fx-ember !text-[11px] !text-[#4ade80]">World Atlas Edition</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-white">
              <KineticHeading text="World Atlas" />
            </h1>
            <p className="text-xs sm:text-sm text-white/75 leading-relaxed">
              {currentGame.description}
            </p>
          </div>

          {/* WorldGuessr Front-Screen 4-Group Vertical Menu (borderless rows + thin dividers + yellow NEW! pills) */}
          <nav className="space-y-1" aria-label="Game modes">
            {/* Group 1: Singleplayer & Quizzes */}
            <div className="py-1">
              <button
                type="button"
                disabled={!isHost}
                onClick={() => {
                  playSound("tap");
                  void onUpdateSettings({ mode: "points", locationPack: "all" });
                }}
                className={`btn fx-19 w-full !justify-start !px-2 !py-2.5 !rounded-lg text-left transition-colors [--bink:#4ade80] ${
                  mode === "points" && locationPack !== "famous_places"
                    ? "bg-[#144119]/60 text-white"
                    : "text-white/90 hover:bg-white/5"
                }`}
              >
                <span className="btn-label flex items-center gap-3">
                  <Compass className="w-5 h-5 shrink-0 text-white" />
                  <span className="text-base sm:text-lg font-bold tracking-tight">Singleplayer</span>
                </span>
              </button>

              <button
                type="button"
                disabled={!isHost}
                onClick={() => {
                  playSound("tap");
                  void onUpdateSettings({ mode: "points", locationPack: "famous_places" });
                }}
                className={`btn fx-19 w-full !justify-start !px-2 !py-2.5 !rounded-lg text-left transition-colors [--bink:#4ade80] ${
                  locationPack === "famous_places"
                    ? "bg-[#144119]/60 text-white"
                    : "text-white/90 hover:bg-white/5"
                }`}
              >
                <span className="btn-label flex items-center gap-3">
                  <Flag className="w-5 h-5 shrink-0 text-white" />
                  <span className="text-base sm:text-lg font-bold tracking-tight">Quizzes</span>
                  <span className="rounded-full bg-[#facc15] text-[#0b1b10] px-2 py-0.5 text-[10px] font-black tracking-wider">
                    NEW!
                  </span>
                </span>
              </button>
            </div>

            <div className="border-t border-white/15 my-1" />

            {/* Group 2: Ranked Duel, Ranked 2v2, Unranked Match */}
            <div className="py-1">
              <button
                type="button"
                disabled={!isHost}
                onClick={() => {
                  playSound("tap");
                  void onUpdateSettings({ mode: "hp_duel" });
                }}
                className={`btn fx-19 w-full !justify-start !px-2 !py-2.5 !rounded-lg text-left transition-colors [--bink:#4ade80] ${
                  mode === "hp_duel" ? "bg-[#144119]/60 text-white" : "text-white/90 hover:bg-white/5"
                }`}
              >
                <span className="btn-label flex items-center gap-3">
                  <Award className="w-5 h-5 shrink-0 text-white" />
                  <span className="text-base sm:text-lg font-bold tracking-tight">Ranked Duel</span>
                </span>
              </button>

              <button
                type="button"
                disabled={!isHost}
                onClick={() => {
                  playSound("tap");
                  void onUpdateSettings({ mode: "team_2v2" });
                }}
                className={`btn fx-19 w-full !justify-start !px-2 !py-2.5 !rounded-lg text-left transition-colors [--bink:#4ade80] ${
                  mode === "team_2v2" ? "bg-[#144119]/60 text-white" : "text-white/90 hover:bg-white/5"
                }`}
              >
                <span className="btn-label flex items-center gap-3">
                  <Users className="w-5 h-5 shrink-0 text-white" />
                  <span className="text-base sm:text-lg font-bold tracking-tight">Ranked 2v2</span>
                  <span className="rounded-full bg-[#facc15] text-[#0b1b10] px-2 py-0.5 text-[10px] font-black tracking-wider">
                    NEW!
                  </span>
                </span>
              </button>

              <button
                type="button"
                disabled={!isHost}
                onClick={() => {
                  playSound("tap");
                  void onUpdateSettings({ mode: "points", locationPack: "all" });
                }}
                className="btn fx-19 w-full !justify-start !px-2 !py-2.5 !rounded-lg text-left text-white/90 hover:bg-white/5 transition-colors [--bink:#4ade80]"
              >
                <span className="btn-label flex items-center gap-3">
                  <Zap className="w-5 h-5 shrink-0 text-white" />
                  <span className="text-base sm:text-lg font-bold tracking-tight">Unranked Match</span>
                </span>
              </button>
            </div>

            <div className="border-t border-white/15 my-1" />

            {/* Group 3: Create Party, Join Party */}
            <div className="py-1">
              <button
                type="button"
                onClick={() => void handleCopy(inviteUrl, "link")}
                className="btn fx-19 w-full !justify-start !px-2 !py-2.5 !rounded-lg text-left text-white/90 hover:bg-white/5 transition-colors [--bink:#4ade80]"
              >
                <span className="btn-label flex items-center gap-3">
                  <UserPlus className="w-5 h-5 shrink-0 text-white" />
                  <span className="text-base sm:text-lg font-bold tracking-tight">Create Party</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  playSound("tap");
                  navigate("/join");
                }}
                className="btn fx-19 w-full !justify-start !px-2 !py-2.5 !rounded-lg text-left text-white/90 hover:bg-white/5 transition-colors [--bink:#4ade80]"
              >
                <span className="btn-label flex items-center gap-3">
                  <LogIn className="w-5 h-5 shrink-0 text-white" />
                  <span className="text-base sm:text-lg font-bold tracking-tight">Join Party</span>
                </span>
              </button>
            </div>

            <div className="border-t border-white/15 my-1" />

            {/* Group 4: Daily Challenge */}
            <div className="py-1">
              <button
                type="button"
                disabled={!isHost}
                onClick={() => {
                  playSound("tap");
                  void onUpdateSettings({
                    mode: "points",
                    region: "world",
                    rounds: 5,
                    timePerRound: 120,
                    locationPack: "all",
                  });
                  showToast("Daily Challenge ready (5 rounds · 120s)", "success");
                }}
                className="btn fx-19 w-full !justify-start !px-2 !py-2.5 !rounded-lg text-left text-white/90 hover:bg-white/5 transition-colors [--bink:#4ade80]"
              >
                <span className="btn-label flex items-center gap-3">
                  <CalendarDays className="w-5 h-5 shrink-0 text-white" />
                  <span className="text-base sm:text-lg font-bold tracking-tight">Daily Challenge</span>
                </span>
              </button>
            </div>
          </nav>

          {/* Bottom-Left Square Icon Bar (matching WorldGuessr's dark forest-green rounded squares) */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              title="Leaderboard"
              onClick={() => {
                playSound("tap");
                navigate("/leaderboard");
              }}
              className="w-11 h-11 rounded-xl bg-[#1a4a24] hover:bg-[#226230] border border-white/15 flex items-center justify-center text-white shadow-md transition-transform active:scale-95 cursor-pointer"
            >
              <Trophy className="w-5 h-5" />
            </button>

            <button
              type="button"
              title="Community Maps"
              onClick={() => {
                playSound("tap");
                navigate("/maps");
              }}
              className="w-11 h-11 rounded-xl bg-[#1a4a24] hover:bg-[#226230] border border-white/15 flex items-center justify-center text-white shadow-md transition-transform active:scale-95 cursor-pointer"
            >
              <MapIcon className="w-5 h-5" />
            </button>

            <button
              type="button"
              title="How to Play"
              onClick={onOpenHowTo}
              className="w-11 h-11 rounded-xl bg-[#1a4a24] hover:bg-[#226230] border border-white/15 flex items-center justify-center text-white shadow-md transition-transform active:scale-95 cursor-pointer"
            >
              <HelpCircle className="w-5 h-5" />
            </button>

            {isHost && room.availableGames.length > 1 && (
              <button
                type="button"
                title="Switch Game"
                onClick={() => setSwitchOpen((o) => !o)}
                className="w-11 h-11 rounded-xl bg-[#1a4a24] hover:bg-[#226230] border border-white/15 flex items-center justify-center text-white shadow-md transition-transform active:scale-95 cursor-pointer"
              >
                <Compass className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              title="Leave Room"
              onClick={onLeave}
              className="w-11 h-11 rounded-xl bg-[#5e1b1b] hover:bg-[#7c2323] border border-red-400/30 flex items-center justify-center text-white shadow-md transition-transform active:scale-95 cursor-pointer"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>

          {switchOpen && isHost && (
            <div className="kn-stagger-in rounded-xl border border-white/15 bg-black/75 backdrop-blur-md p-2 max-h-44 overflow-y-auto grid grid-cols-2 gap-1.5">
              {room.availableGames.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => {
                    setSwitchOpen(false);
                    if (g.id !== room.selectedGameId) void onSwitchGame(g.id);
                  }}
                  className={`px-2.5 py-1.5 rounded-lg text-xs text-left truncate transition-colors ${
                    g.id === room.selectedGameId
                      ? "bg-[#228b3b] text-white font-bold"
                      : "bg-white/5 hover:bg-white/15 text-white/80"
                  }`}
                >
                  {g.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right Column: GeoGuessr-inspired Glass Cards + Start CTA + Room Invite + Players */}
        <div className="lg:col-span-7 space-y-4 kn-stagger-in" style={{ animationDelay: "90ms" }}>
          {/* Primary Launch Card */}
          <div className="kn-aurora rounded-2xl border border-[#245734] bg-[#0b1c10]/88 backdrop-blur-xl p-5 shadow-2xl space-y-4">
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#4ade80]">
                  Room Code &amp; Invite
                </div>
                <div className="flex items-center gap-2 mt-1">
                  <div className="fx-keycap" role="img" aria-label={room.code}>
                    {room.code.split("").map((ch, i) => (
                      <b key={i} aria-hidden="true" style={{ ["--i" as string]: i }}>
                        {ch}
                      </b>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(room.code, "code")}
                    className="kn-btn-glass rounded-xl px-3 py-2 text-xs font-bold text-white inline-flex items-center gap-1.5"
                  >
                    {copied === "code" ? <Check className="w-3.5 h-3.5 text-[#4ade80]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Copy</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(inviteUrl, "link")}
                    className="kn-btn-glass rounded-xl px-3 py-2 text-xs font-bold text-white inline-flex items-center gap-1.5"
                  >
                    {copied === "link" ? <Check className="w-3.5 h-3.5 text-[#4ade80]" /> : <LinkIcon className="w-3.5 h-3.5" />}
                    <span>Link</span>
                  </button>
                </div>
              </div>

              <div className="text-right">
                <div className="text-[11px] uppercase tracking-wider text-white/60 font-semibold">
                  Match Rule
                </div>
                <div className="text-sm font-black text-[#ffd700] font-mono-tabular">
                  {rounds} {rounds === 1 ? "Round" : "Rounds"} · {timePerRound === 0 ? "∞ Unlimited" : `${timePerRound}s`}
                </div>
              </div>
            </div>

            {/* Region & Movement Pills */}
            <div className="relative z-10 space-y-2.5 pt-2 border-t border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-white/75">
                  Region Selection
                </span>
                <div className="flex items-center gap-1 rounded-xl bg-black/45 p-1 border border-white/10">
                  {MOVE_MODES.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!isHost}
                      onClick={() => {
                        playSound("tap");
                        void onUpdateSettings({ moveMode: m.id });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors ${
                        moveMode === m.id
                          ? "bg-[#228b3b] text-white"
                          : "text-white/65 hover:text-white"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {REGIONS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    disabled={!isHost}
                    onClick={() => {
                      playSound("tap");
                      void onUpdateSettings({ region: r.id });
                    }}
                    className={`kn-btn-squish rounded-xl px-3 py-1.5 text-xs font-bold border transition-all ${
                      region === r.id
                        ? "bg-[#1d5e2a] border-[#4ade80] text-white shadow-[0_0_16px_rgba(74,222,128,0.28)]"
                        : "bg-black/35 border-white/15 text-white/75 hover:border-white/35"
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Difficulty / Timer / Hint Quick Row */}
            <div className="relative z-10 grid grid-cols-3 gap-2 pt-1">
              <div className="rounded-xl bg-black/40 border border-white/10 p-2.5">
                <div className="text-[10px] uppercase text-white/55 font-bold">Difficulty</div>
                <select
                  aria-label="Difficulty"
                  disabled={!isHost}
                  value={difficulty}
                  onChange={(e) => void onUpdateSettings({ difficulty: e.target.value })}
                  className="mt-0.5 w-full bg-transparent text-xs font-bold text-white focus:outline-none cursor-pointer"
                >
                  <option value="mixed" className="bg-[#0b1c10]">Mixed</option>
                  <option value="easy" className="bg-[#0b1c10]">Easy</option>
                  <option value="medium" className="bg-[#0b1c10]">Medium</option>
                  <option value="hard" className="bg-[#0b1c10]">Hard</option>
                </select>
              </div>

              <div className="rounded-xl bg-black/40 border border-white/10 p-2.5">
                <div className="text-[10px] uppercase text-white/55 font-bold flex items-center gap-1">
                  <Compass className="w-3 h-3 text-[#4ade80]" /> Rounds
                </div>
                <div className="mt-1 flex items-center gap-1">
                  <select
                    aria-label="Rounds"
                    disabled={!isHost}
                    value={String([3, 5, 10, 15, 20].includes(rounds) ? rounds : "custom")}
                    onChange={(e) => {
                      if (e.target.value !== "custom") {
                        void onUpdateSettings({ rounds: Number(e.target.value) });
                      }
                    }}
                    className="w-full bg-transparent text-xs font-bold text-white focus:outline-none cursor-pointer"
                  >
                    <option value="3" className="bg-[#0b1c10]">3 Rounds</option>
                    <option value="5" className="bg-[#0b1c10]">5 Rounds (Std)</option>
                    <option value="10" className="bg-[#0b1c10]">10 Rounds</option>
                    <option value="15" className="bg-[#0b1c10]">15 Rounds</option>
                    <option value="20" className="bg-[#0b1c10]">20 Rounds</option>
                    <option value="custom" className="bg-[#0b1c10]">Custom ({rounds})</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={25}
                    aria-label="Custom Rounds Count"
                    disabled={!isHost}
                    value={rounds}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(25, Number(e.target.value) || 5));
                      void onUpdateSettings({ rounds: val });
                    }}
                    className="w-11 rounded bg-black/50 border border-white/15 px-1 py-0.5 text-[11px] font-bold text-center text-white focus:outline-none focus:border-[#4ade80]"
                  />
                </div>
              </div>

              <div className="rounded-xl bg-black/40 border border-white/10 p-2.5">
                <div className="text-[10px] uppercase text-white/55 font-bold flex items-center gap-1">
                  <Timer className="w-3 h-3 text-[#4ade80]" /> Timer
                </div>
                <select
                  aria-label="Round Timer"
                  disabled={!isHost}
                  value={String(timePerRound)}
                  onChange={(e) => void onUpdateSettings({ timePerRound: Number(e.target.value) })}
                  className="mt-1 w-full bg-transparent text-xs font-bold text-white focus:outline-none cursor-pointer"
                >
                  <option value="42" className="bg-[#0b1c10]">42s (Blitz)</option>
                  <option value="60" className="bg-[#0b1c10]">60s (1m)</option>
                  <option value="90" className="bg-[#0b1c10]">90s (1.5m)</option>
                  <option value="120" className="bg-[#0b1c10]">120s (2m · Std)</option>
                  <option value="180" className="bg-[#0b1c10]">180s (3m)</option>
                  <option value="300" className="bg-[#0b1c10]">300s (5m)</option>
                  <option value="600" className="bg-[#0b1c10]">600s (10m)</option>
                  <option value="0" className="bg-[#0b1c10]">∞ Unlimited</option>
                </select>
              </div>

              <button
                type="button"
                disabled={!isHost}
                onClick={() => void onUpdateSettings({ allowHint: !allowHint })}
                className={`rounded-xl border p-2.5 text-left transition-colors ${
                  allowHint
                    ? "bg-[#144119]/60 border-[#4ade80]/50"
                    : "bg-black/40 border-white/10"
                }`}
              >
                <div className="text-[10px] uppercase text-white/55 font-bold flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-[#ffd700]" /> Hint
                </div>
                <div className="mt-0.5 text-xs font-bold text-white">
                  {allowHint ? "On (-500 pts)" : "Off"}
                </div>
              </button>
            </div>

            {/* Location Pack: Outdoor Streets (Default) vs Famous Places vs Highways */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-black/40 border border-white/10 px-3 py-2 text-xs">
              <span className="text-white/80 font-semibold">
                Location Pack:{" "}
                <strong className="text-[#4ade80]">
                  {locationPack === "famous_places"
                    ? "Famous Places"
                    : locationPack === "roads"
                      ? "Highways & Scenic Roads"
                      : "Outdoor Streets & Cities (Default)"}
                </strong>
              </span>
              <div className="flex items-center gap-1">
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
                    disabled={!isHost}
                    onClick={() => {
                      playSound("tap");
                      void onUpdateSettings({ locationPack: pack.id });
                    }}
                    className={`kn-btn-squish rounded-lg px-2.5 py-1 text-[11px] font-bold border transition-colors ${
                      locationPack === pack.id
                        ? "bg-[#1d5e2a] border-[#4ade80]/60 text-white"
                        : "bg-black/30 border-white/10 text-white/70 hover:text-white"
                    }`}
                  >
                    {pack.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Movable Roads Toggle (Movable Only Default) */}
            <div className="relative z-10 flex items-center justify-between gap-2 rounded-xl bg-black/40 border border-white/10 px-3 py-2 text-xs">
              <span className="text-white/80 font-semibold">
                Street Coverage:{" "}
                <strong className="text-[#4ade80]">
                  {onlyMovable ? "Movable Roads Only" : "Include Static Trekkers"}
                </strong>
              </span>
              <button
                type="button"
                disabled={!isHost}
                onClick={() => {
                  playSound("tap");
                  void onUpdateSettings({ onlyMovable: !onlyMovable });
                }}
                className={`kn-btn-squish rounded-lg px-2.5 py-1 text-[11px] font-bold border ${
                  onlyMovable
                    ? "bg-[#1d5e2a] border-[#4ade80]/60 text-white"
                    : "bg-amber-500/20 border-amber-400/50 text-amber-200"
                }`}
              >
                {onlyMovable ? "Movable Only" : "Static + Movable"}
              </button>
            </div>

            {/* Hero Start Button (Kinetics kn-btn-push + kn-btn-shine!) */}
            <div className="relative z-10 pt-2">
              {isHost ? (
                <>
                  <button
                    type="button"
                    disabled={Boolean(startDisabledReason)}
                    onClick={() => {
                      playSound("tap");
                      onStart();
                    }}
                    className="kn-btn-shine kn-btn-squish w-full !rounded-xl !min-h-[50px] !text-base font-black tracking-wide !bg-gradient-to-r !from-[#228b3b] !via-[#16a34a] !to-[#15803d] shadow-[0_10px_28px_rgba(34,197,94,0.35)]"
                  >
                    <Play className="w-5 h-5 fill-current" />
                    <span>Start {currentGame.name}</span>
                  </button>
                  {startDisabledReason && (
                    <p className="mt-2 text-xs text-center text-amber-300" data-testid="start-disabled-reason">
                      {startDisabledReason}
                    </p>
                  )}
                </>
              ) : (
                <div className="rounded-xl bg-black/50 border border-white/15 px-4 py-3 flex items-center justify-center gap-3 text-sm text-white/80">
                  <HelixLoader className="shrink-0 scale-75" />
                  <span>Waiting for the host to launch {currentGame.name}...</span>
                </div>
              )}
            </div>
          </div>

          {/* Players & Session Scoreboard Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="kn-card-lift rounded-2xl border border-[#245734]/80 bg-[#0b1c10]/85 backdrop-blur-md p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-white/80">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-[#4ade80]" />
                  Explorers ({room.players.length}/{currentGame.maxPlayers})
                </span>
                {mode === "team_2v2" && (
                  <span className="text-[10px] text-[#ffd700] uppercase">2v2 Teams</span>
                )}
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {room.players.map((p, idx) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <PlayerAvatar avatarId={p.avatarId} initials={p.initials} size="xs" />
                      <span className="font-bold truncate">{p.nickname}</span>
                      {p.isHost && <Shield className="w-3 h-3 text-[#ffd700] shrink-0" />}
                    </div>
                    {mode === "team_2v2" && (
                      <span
                        className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                          idx % 2 === 0
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-sky-500/20 text-sky-300"
                        }`}
                      >
                        {idx % 2 === 0 ? "Alpha" : "Bravo"}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="kn-card-lift rounded-2xl border border-[#245734]/80 bg-[#0b1c10]/85 backdrop-blur-md p-4 space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white/80">
                <Trophy className="w-4 h-4 text-[#ffd700]" />
                <span>Session Leaderboard</span>
              </div>
              <div className="space-y-1.5 max-h-36 overflow-y-auto">
                {room.sessionScores.map((s) => (
                  <div
                    key={s.playerId}
                    className="flex items-center justify-between gap-2 rounded-xl bg-black/40 border border-white/10 px-2.5 py-1.5 text-xs"
                  >
                    <span className="font-semibold truncate">{s.nickname}</span>
                    <span className="font-mono-tabular font-bold text-[#4ade80] shrink-0">
                      {s.totalPoints.toLocaleString()} pts
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
