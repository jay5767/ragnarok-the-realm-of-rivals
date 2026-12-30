import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { motion } from "framer-motion";
import { useNavigate } from "react-router-dom";

const AtlasDropLobby = lazy(() =>
  import("../games/atlasdrop/AtlasDropLobby").then((m) => ({ default: m.AtlasDropLobby }))
);
import { QRCodeSVG } from "qrcode.react";
import {
  Check,
  ChevronDown,
  Copy,
  HelpCircle,
  Link as LinkIcon,
  LogOut,
  Maximize2,
  Minimize2,
  Play,
  RotateCcw,
  Send,
  Share2,
  Smile,
} from "lucide-react";
import type { RoomSnapshot } from "@ctp/shared";
import { useAuth } from "../auth/AuthContext";
import { useSocket } from "../context/SocketContext";
import { useTheme } from "../context/ThemeContext";
import { useToast } from "../components/Toast";
import { PlayerChip } from "../components/PlayerChip";
import { AvatarPicker } from "../components/AvatarPicker";
import { Scoreboard } from "../components/Scoreboard";
import { HowToPlayModal } from "../components/HowToPlayModal";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { HelixLoader } from "../components/HelixLoader";
import { SchemaSettingsPanel } from "../components/SettingsPanel";
import { ReactionBar } from "../components/ReactionBar";
import { ResultsPodium } from "../components/ResultsPodium";
import { Confetti } from "../components/Confetti";
import { LiveGameChat } from "../components/LiveGameChat";
import { RoomSocialDock } from "../components/RoomSocialDock";
import { getClientGame } from "../registry";
import { copyToClipboard } from "../utils/clipboard";
import { useSound } from "../context/SoundContext";
import { DefaultCommentIcon } from "../components/ReactionStageOverlay";
import { getCommentTheme, matchDefaultComment } from "../utils/defaultComments";

interface RoomWorkspaceProps {
  room: RoomSnapshot;
}

export function RoomWorkspace({ room }: RoomWorkspaceProps) {
  const navigate = useNavigate();
  const { user, apiFetch, syncAvatar } = useAuth();
  const { theme } = useTheme();
  const { showToast } = useToast();
  const { playSound } = useSound();
  const [friendUserIds, setFriendUserIds] = useState<Set<string>>(() => new Set());
  const [pendingFriendUserIds, setPendingFriendUserIds] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (!user) {
      setFriendUserIds(new Set());
      setPendingFriendUserIds(new Set());
      return;
    }
    let cancelled = false;
    void Promise.all([
      apiFetch("/api/friends").then((r: Response) => (r.ok ? r.json() : null)),
      apiFetch("/api/friends/requests").then((r: Response) => (r.ok ? r.json() : null)),
    ])
      .then(([friendsData, reqData]) => {
        if (cancelled) return;
        const fIds = new Set<string>();
        const pIds = new Set<string>();
        for (const f of (friendsData?.friends ?? []) as Array<{ id?: string }>) {
          if (f.id) fIds.add(f.id);
        }
        for (const r of (reqData?.outgoing ?? []) as Array<{ receiverId?: string }>) {
          if (r.receiverId) pIds.add(r.receiverId);
        }
        for (const r of (reqData?.incoming ?? []) as Array<{ senderId?: string }>) {
          if (r.senderId) pIds.add(r.senderId);
        }
        setFriendUserIds(fIds);
        setPendingFriendUserIds(pIds);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, apiFetch]);

  const handleAddRoomFriend = useCallback(
    async (targetUserId: string, nickname: string) => {
      try {
        const res = await apiFetch("/api/friends/request", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ targetUserId }),
        });
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
        if (!res.ok || data.ok === false) {
          showToast(data.error || "Could not send friend request", "error");
          return;
        }
        setPendingFriendUserIds((prev) => new Set(prev).add(targetUserId));
        showToast(`Friend request sent to ${nickname}`, "success");
      } catch {
        showToast("Could not send friend request", "error");
      }
    },
    [apiFetch, showToast]
  );
  const {
    selectGame,
    updateSettings,
    updateAvatar,
    kickPlayer,
    startGame,
    playAgain,
    backToLobby,
    leaveRoom,
    sendChat,
    sendReaction,
    sendGameAction,
    getServerNow,
  } = useSocket();

  const [howToOpen, setHowToOpen] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [copiedType, setCopiedType] = useState<"code" | "link" | null>(null);
  const [changeGameMode, setChangeGameMode] = useState(false);
  const [switchGameOpen, setSwitchGameOpen] = useState(false);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [hostTransferSecs, setHostTransferSecs] = useState<number | null>(null);
  const [isGameFullscreen, setIsGameFullscreen] = useState(false);
  const gameStageRef = useRef<HTMLDivElement | null>(null);
  const enteredNativeFullscreenRef = useRef(false);

  const self = room.players.find((p) => p.id === room.selfId);
  const isHost = Boolean(self?.isHost);
  const currentGame =
    room.availableGames.find((g) => g.id === room.selectedGameId) ?? room.availableGames[0];
  const clientMod = getClientGame(room.selectedGameId);

  const inviteUrl = `${window.location.origin}/r/${room.code}`;
  const canWebShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  useEffect(() => {
    if (!room.hostTransferDeadline) {
      setHostTransferSecs(null);
      return;
    }
    const update = () => {
      const secs = Math.max(0, Math.ceil((room.hostTransferDeadline! - getServerNow()) / 1000));
      setHostTransferSecs(secs);
    };
    update();
    const id = window.setInterval(update, 500);
    return () => window.clearInterval(id);
  }, [room.hostTransferDeadline, getServerNow]);

  const enterGameFullscreen = useCallback(async () => {
    setIsGameFullscreen(true);
    const el = gameStageRef.current;
    if (el && typeof el.requestFullscreen === "function" && !document.fullscreenElement) {
      try {
        await el.requestFullscreen();
        enteredNativeFullscreenRef.current = true;
      } catch {
        enteredNativeFullscreenRef.current = false;
      }
    }
  }, []);

  const exitGameFullscreen = useCallback(async () => {
    enteredNativeFullscreenRef.current = false;
    setIsGameFullscreen(false);
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Ignore if already exited
      }
    }
  }, []);

  const toggleGameFullscreen = useCallback(() => {
    if (isGameFullscreen) {
      void exitGameFullscreen();
    } else {
      void enterGameFullscreen();
    }
  }, [isGameFullscreen, enterGameFullscreen, exitGameFullscreen]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (document.fullscreenElement === gameStageRef.current) {
        enteredNativeFullscreenRef.current = true;
        setIsGameFullscreen(true);
      } else if (!document.fullscreenElement && enteredNativeFullscreenRef.current) {
        enteredNativeFullscreenRef.current = false;
        setIsGameFullscreen(false);
      }
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isGameFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.fullscreenElement) {
        void exitGameFullscreen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isGameFullscreen, exitGameFullscreen]);

  useEffect(() => {
    if (room.status !== "PLAYING" && isGameFullscreen) {
      void exitGameFullscreen();
    }
  }, [room.status, isGameFullscreen, exitGameFullscreen]);

  const connectedPlayers = useMemo(
    () => room.players.filter((p) => p.connected),
    [room.players]
  );

  const startDisabledReason = useMemo(() => {
    if (!currentGame.implemented) {
      return `${currentGame.name} is unavailable.`;
    }
    if (currentGame.id === "trivia-blitz") {
      const hasCategories = Array.isArray(room.settings.categories) && room.settings.categories.length > 0;
      const hasPlacement =
        Array.isArray(room.settings.placementTopics) && room.settings.placementTopics.length > 0;
      if (!hasCategories && !hasPlacement) {
        return "Select at least 1 General Category or Placement (DSA & Aptitude) topic to start.";
      }
    } else if (
      (currentGame.id === "imposter" ||
        currentGame.id === "guess-the-logo" ||
        currentGame.id === "emoji-decoder") &&
      Array.isArray(room.settings.categories) &&
      room.settings.categories.length === 0
    ) {
      return "Select at least 1 category to start.";
    }
    const effectiveMinPlayers =
      (currentGame.id === "imposter" && Boolean(room.settings.passThePhone)) ||
      (currentGame.id === "word-chain" && Boolean(room.settings.vsBot))
        ? 1
        : currentGame.minPlayers;
    if (connectedPlayers.length < effectiveMinPlayers) {
      return `Need at least ${effectiveMinPlayers} players to start (${connectedPlayers.length}/${effectiveMinPlayers}).`;
    }
    if (connectedPlayers.length > currentGame.maxPlayers) {
      return `Maximum ${currentGame.maxPlayers} players allowed.`;
    }
    return null;
  }, [
    connectedPlayers.length,
    currentGame,
    room.settings.categories,
    room.settings.placementTopics,
    room.settings.passThePhone,
    room.settings.vsBot,
  ]);

  const copyText = async (value: string, type: "code" | "link") => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedType(type);
      showToast(type === "code" ? "Room code copied" : "Invite link copied", "success");
      window.setTimeout(() => setCopiedType(null), 1600);
    } else {
      showToast("Copy failed", "error");
    }
  };

  const handleShare = async () => {
    if (!canWebShare) return;
    try {
      await navigator.share({
        title: `${currentGame.name} — Join Room ${room.code}`,
        text: `Join my ${currentGame.name} room with code ${room.code}`,
        url: inviteUrl,
      });
    } catch {
      // User cancelled share dialog
    }
  };

  const handleLeave = async () => {
    await leaveRoom();
    navigate("/");
  };

  const handleChatSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    const res = await sendChat(text);
    if (!res.ok) {
      showToast(res.error, "error");
      return;
    }
    const matched = matchDefaultComment(text);
    if (matched) {
      const commentTheme = getCommentTheme(matched);
      playSound(commentTheme.sound);
      sendReaction(matched);
    }
    setChatInput("");
  };

  const handleStart = async () => {
    const res = await startGame();
    if (!res.ok) {
      showToast(res.error, "error");
    }
  };

  const SettingsComponent = clientMod?.SettingsPanel ?? SchemaSettingsPanel;

  if (room.status === "PLAYING" && clientMod) {
    const PlayScreen = clientMod.PlayScreen;
    if (currentGame.id === "atlas-drop") {
      return (
        <ErrorBoundary
          key={`${room.code}-${currentGame.id}-play`}
          fallbackTitle={`${currentGame.name} encountered a display error`}
        >
          <Suspense
            fallback={
              <div className="fixed inset-0 bg-[#0b0c10] flex items-center justify-center text-white text-sm">
                <HelixLoader />
              </div>
            }
          >
            <PlayScreen room={room} sendAction={sendGameAction} />
          </Suspense>
        </ErrorBoundary>
      );
    }
    return (
      <div
        ref={gameStageRef}
        className={
          isGameFullscreen
            ? "fixed inset-0 z-[70] bg-[var(--bg)] text-[var(--text)] flex flex-col overflow-hidden"
            : "space-y-2"
        }
      >
        <div
          className={
            isGameFullscreen
              ? "px-3 py-1.5 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md flex flex-wrap items-center justify-between gap-2 shrink-0"
              : "ctp-container pt-2 flex flex-wrap items-center justify-between gap-2"
          }
        >
          <div className="text-[11px] font-mono text-[var(--muted)]">
            Room <span className="font-bold text-[var(--text)]">{room.code}</span> · {currentGame.name}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <RoomSocialDock
              roomCode={room.code}
              gameId={currentGame.id}
              gameName={currentGame.name}
              compact
            />
            <button
              type="button"
              data-testid="game-fullscreen-toggle"
              onClick={toggleGameFullscreen}
              aria-label={isGameFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              title={isGameFullscreen ? "Exit Fullscreen (Esc)" : "Fullscreen Mode"}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                isGameFullscreen
                  ? "bg-purple-600 border-purple-500 text-white hover:bg-purple-500"
                  : "bg-[var(--surface)] border-[var(--border)] text-[var(--text)] hover:border-purple-500/50 hover:bg-purple-500/10"
              }`}
            >
              {isGameFullscreen ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Exit Fullscreen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Fullscreen</span>
                </>
              )}
            </button>
          </div>
        </div>
        <div className={isGameFullscreen ? "flex-1 min-h-0 overflow-y-auto px-1 sm:px-3 py-2" : ""}>
          <ErrorBoundary key={`${room.code}-${currentGame.id}-play`} fallbackTitle={`${currentGame.name} encountered a display error`}>
            <Suspense
              fallback={
                <div className="ctp-container py-12">
                  <div className="ctp-card py-8 flex flex-col items-center gap-3 text-center text-sm text-[var(--muted)]">
                    <HelixLoader />
                    <span>Loading {currentGame.name}...</span>
                  </div>
                </div>
              }
            >
              <PlayScreen room={room} sendAction={sendGameAction} />
            </Suspense>
          </ErrorBoundary>
        </div>
        <LiveGameChat room={room} floatingBox={isGameFullscreen} />
      </div>
    );
  }

  if (room.status === "RESULTS" && room.lastResult) {
    if (room.lastResult.gameId === "atlas-drop") {
      const isWinner = room.lastResult.rankings.some(
        (r) => r.playerId === room.selfId && r.isWinner
      );
      const details = (room.lastResult.details ?? {}) as {
        mode?: string;
        perRoundScores?: Record<string, number[]>;
        teamScores?: { A: number; B: number };
      };
      const myRounds = details.perRoundScores?.[room.selfId] ?? [];
      return (
        <div className="ctp-container py-8 space-y-6">
          <Confetti active={isWinner} />
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
            <div>
              <p className="text-xs font-mono-tabular uppercase tracking-wider text-emerald-400 font-bold">
                Room {room.code} · Final Results
              </p>
              <h1 className="text-2xl font-semibold tracking-tight">{currentGame.name}</h1>
            </div>
            <button type="button" onClick={handleLeave} className="ctp-btn-secondary">
              <LogOut className="w-4 h-4" />
              <span>Leave</span>
            </button>
          </div>

          <ResultsPodium result={room.lastResult} selfId={room.selfId} players={room.players} />

          {myRounds.length > 0 && (
            <div className="ctp-card space-y-2">
              <h2 className="text-sm font-bold text-emerald-400">Your Per-Round Scores</h2>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {myRounds.map((pts, i) => (
                  <div
                    key={i}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 text-center"
                  >
                    <div className="text-[10px] uppercase text-[var(--muted)] font-semibold">
                      Round {i + 1}
                    </div>
                    <div className="text-sm font-mono-tabular font-black text-emerald-400">
                      {pts.toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {details.mode === "team_2v2" && details.teamScores && (
            <div className="grid grid-cols-2 gap-3">
              <div className="ctp-card text-center">
                <div className="text-xs font-bold text-emerald-400">Team Alpha</div>
                <div className="text-xl font-black font-mono-tabular">{details.teamScores.A.toLocaleString()}</div>
              </div>
              <div className="ctp-card text-center">
                <div className="text-xs font-bold text-sky-400">Team Bravo</div>
                <div className="text-xl font-black font-mono-tabular">{details.teamScores.B.toLocaleString()}</div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-4">
              {isHost ? (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await playAgain();
                      if (!res.ok) showToast(res.error, "error");
                    }}
                    className="ctp-btn-primary !bg-emerald-600 hover:!bg-emerald-500 !text-white !border-0 px-6"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Play Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await backToLobby();
                      if (!res.ok) showToast(res.error, "error");
                    }}
                    className="ctp-btn-secondary px-5"
                  >
                    Back to Lobby
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 flex items-center gap-3 text-sm text-[var(--muted)]">
                  <HelixLoader className="shrink-0 scale-75" />
                  <span>Waiting for the host to start another match or return to the lobby.</span>
                </div>
              )}
            </div>
            <div className="lg:col-span-5">
              <Scoreboard
                entries={room.sessionScores}
                selfId={room.selfId}
                title="Session Scoreboard"
              />
            </div>
          </div>
        </div>
      );
    }

    const ResultsScreen = clientMod?.ResultsScreen;
    const isWinner = room.lastResult.rankings.some(
      (r) => r.playerId === room.selfId && r.isWinner
    );
    return (
      <div className="ctp-container py-8 space-y-8">
        <Confetti active={isWinner} />
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div>
            <p className="text-xs font-mono-tabular uppercase tracking-wider text-[var(--muted)]">
              Room {room.code} · Final Results
            </p>
            <h1 className="text-2xl font-semibold tracking-tight">{currentGame.name}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <RoomSocialDock
              roomCode={room.code}
              gameId={currentGame.id}
              gameName={currentGame.name}
              compact
            />
            <button type="button" onClick={handleLeave} className="ctp-btn-secondary">
              <LogOut className="w-4 h-4" />
              <span>Leave</span>
            </button>
          </div>
        </div>

        {ResultsScreen ? (
          <ErrorBoundary key={`${room.code}-${currentGame.id}-results`} fallbackTitle="Results view encountered an error">
            <Suspense
              fallback={
                <div className="ctp-card py-6 flex flex-col items-center gap-3 text-sm text-[var(--muted)]">
                  <HelixLoader />
                  <span>Loading results...</span>
                </div>
              }
            >
              <ResultsScreen room={room} result={room.lastResult} />
            </Suspense>
          </ErrorBoundary>
        ) : (
          <ResultsPodium result={room.lastResult} selfId={room.selfId} players={room.players} />
        )}

        {room.lastResult.gameId === "trivia-blitz" &&
          Array.isArray((room.lastResult.details as { questions?: unknown[] } | undefined)?.questions) && (
            <details className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <summary className="cursor-pointer text-sm font-bold flex items-center justify-between">
                <span>
                  Review Questions (
                  {((room.lastResult.details as { questions: unknown[] }).questions).length})
                </span>
                <span className="text-xs font-normal text-[var(--muted)]">Click to expand</span>
              </summary>
              <div className="mt-4 space-y-3 max-h-96 overflow-y-auto pr-1">
                {(
                  room.lastResult.details as {
                    questions: Array<{
                      category: string;
                      difficulty?: number;
                      question: string;
                      correctAnswer: string;
                      explanation: string;
                    }>;
                  }
                ).questions.map((q, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-wider text-violet-600 dark:text-violet-300">
                      <span>
                        Q{idx + 1} · {q.category}
                      </span>
                    </div>
                    <p className="text-sm font-semibold text-[var(--text)]">{q.question}</p>
                    <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                      Answer: {q.correctAnswer}
                    </div>
                    {q.explanation && (
                      <p className="text-xs text-[var(--muted)] leading-relaxed">{q.explanation}</p>
                    )}
                  </div>
                ))}
              </div>
            </details>
          )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            {isHost ? (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-mono-tabular uppercase tracking-wider font-semibold text-[var(--muted)]">
                    Host Controls
                  </span>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await playAgain();
                      if (!res.ok) showToast(res.error, "error");
                    }}
                    className="ctp-btn-primary !bg-gradient-to-r from-sky-500 to-cyan-500 !text-white !border-0 px-6 shadow-md shadow-sky-500/20"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>Play Again</span>
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await backToLobby();
                      if (!res.ok) showToast(res.error, "error");
                    }}
                    className="ctp-btn-secondary px-5"
                  >
                    Back to Lobby
                  </button>
                  {room.availableGames.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setChangeGameMode((v) => !v)}
                      className="ctp-btn-secondary px-5"
                    >
                      Change Game
                    </button>
                  )}
                </div>
                {changeGameMode && room.availableGames.length > 1 && (
                  <div className="pt-3 border-t border-[var(--border)] flex flex-wrap gap-2">
                    {room.availableGames.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={async () => {
                          const res = await selectGame(g.id);
                          if (!res.ok) showToast(res.error, "error");
                          setChangeGameMode(false);
                        }}
                        className="ctp-btn-secondary"
                      >
                        {g.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 flex items-center gap-3 text-sm text-[var(--muted)]">
                <HelixLoader className="shrink-0 scale-75" />
                <span>Waiting for host to hit Play Again, switch games, or return to the lobby.</span>
              </div>
            )}
          </div>
          <div className="lg:col-span-5">
            <Scoreboard
              entries={room.sessionScores}
              selfId={room.selfId}
              title="Session Scoreboard"
            />
          </div>
        </div>
        <LiveGameChat room={room} floatingBox={isGameFullscreen} />
      </div>
    );
  }

  // LOBBY — Dedicated WorldGuessr-style atmospheric lobby for Atlas Drop ONLY
  if (currentGame.id === "atlas-drop") {
    return (
      <>
        <Suspense
          fallback={
            <div className="min-h-[calc(100vh-64px)] bg-[#07140b] flex items-center justify-center">
              <HelixLoader />
            </div>
          }
        >
          <AtlasDropLobby
            room={room}
            currentGame={currentGame}
            isHost={isHost}
            startDisabledReason={startDisabledReason}
            onStart={() => void handleStart()}
            onUpdateSettings={async (patch) => {
              const res = await updateSettings(patch);
              if (!res.ok) showToast(res.error, "error");
            }}
            onLeave={() => void handleLeave()}
            onOpenHowTo={() => setHowToOpen(true)}
            onSwitchGame={async (gid) => {
              const res = await selectGame(gid);
              if (!res.ok) showToast(res.error, "error");
            }}
          />
        </Suspense>
        <HowToPlayModal
          open={howToOpen}
          onClose={() => setHowToOpen(false)}
          gameName={currentGame.name}
          info={currentGame.howToPlay}
        />
      </>
    );
  }

  // LOBBY — Two clean columns on desktop, stacked on mobile
  return (
    <div className="ctp-container py-6 space-y-6">
      {/* Top Bar: Large Room Code + Copy/Share/QR + Actions */}
      <div className="ctp-card p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="flex flex-wrap items-center gap-5 min-w-0">
          <div
            className="p-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] shrink-0"
            title="Scan to join room"
          >
            <QRCodeSVG
              value={inviteUrl}
              size={72}
              bgColor="transparent"
              fgColor={theme === "dark" ? "#fafafa" : "#111111"}
              level="M"
            />
          </div>

          <div className="space-y-2 min-w-0">
            <div className="text-xs uppercase tracking-wider text-[var(--muted)] font-semibold">
              Room Code
            </div>
            <div
              data-testid="room-code-display"
              className="fx-keycap !flex-nowrap whitespace-nowrap"
              role="img"
              aria-label={room.code}
            >
              {room.code.split("").map((ch, i) => (
                <b key={i} aria-hidden="true" style={{ ["--i" as string]: i }}>
                  {ch}
                </b>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => copyText(room.code, "code")}
                className="btn fx-50 !min-h-[42px] !px-3.5 !py-2 !rounded-xl !border-[var(--border)] hover:!border-[var(--bink)] !text-xs sm:!text-sm !normal-case !tracking-normal font-medium"
              >
                <span className="btn-label">
                  {copiedType === "code" ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>Copy Code</span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => copyText(inviteUrl, "link")}
                className="btn fx-50 !min-h-[42px] !px-3.5 !py-2 !rounded-xl !border-[var(--border)] hover:!border-[var(--bink)] !text-xs sm:!text-sm !normal-case !tracking-normal font-medium"
              >
                <span className="btn-label">
                  {copiedType === "link" ? (
                    <Check className="w-4 h-4" />
                  ) : (
                    <LinkIcon className="w-4 h-4" />
                  )}
                  <span>Copy Link</span>
                </span>
              </button>
              {canWebShare && (
                <button
                  type="button"
                  onClick={handleShare}
                  className="btn fx-50 !min-h-[42px] !px-3.5 !py-2 !rounded-xl !border-[var(--border)] hover:!border-[var(--bink)] !text-xs sm:!text-sm !normal-case !tracking-normal font-medium"
                >
                  <span className="btn-label">
                    <Share2 className="w-4 h-4" />
                    <span>Share</span>
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 lg:justify-end">
          <RoomSocialDock
            roomCode={room.code}
            gameId={currentGame.id}
            gameName={currentGame.name}
          />
          <button
            type="button"
            onClick={() => setHowToOpen(true)}
            className="btn fx-50 !min-h-[42px] !px-3.5 !py-2 !rounded-xl !border-[var(--border)] hover:!border-[var(--bink)] !text-xs sm:!text-sm !normal-case !tracking-normal font-medium"
          >
            <span className="btn-label">
              <HelpCircle className="w-4 h-4" />
              <span>How to Play</span>
            </span>
          </button>
          <button
            type="button"
            onClick={handleLeave}
            className="btn fx-50 !min-h-[42px] !px-3.5 !py-2 !rounded-xl !border-[var(--border)] hover:!border-[var(--bink)] !text-xs sm:!text-sm !normal-case !tracking-normal font-medium"
          >
            <span className="btn-label">
              <LogOut className="w-4 h-4" />
              <span>Leave</span>
            </span>
          </button>
        </div>
      </div>

      {hostTransferSecs !== null && (
        <div
          role="status"
          className="ctp-card-solid px-4 py-3 text-sm flex items-center justify-between border-dashed"
        >
          <span>Host disconnected. Ownership transfers automatically if they do not return.</span>
          <span className="font-mono-tabular font-bold">{hostTransferSecs}s</span>
        </div>
      )}

      {/* Two-column Lobby Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Players + Chat + Session Scoreboard */}
        <div className="lg:col-span-5 min-w-0 space-y-6">
          <div className="ctp-card space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {(() => {
                const configuredMax = Number(room.settings.maxPlayers);
                const maxSlots =
                  Number.isInteger(configuredMax) &&
                  configuredMax >= currentGame.minPlayers &&
                  configuredMax <= currentGame.maxPlayers
                    ? configuredMax
                    : currentGame.maxPlayers;
                return (
                  <h2 className="text-base font-semibold">
                    Players ({room.players.length}/{maxSlots})
                  </h2>
                );
              })()}
              <div className="flex items-center gap-2">
                {self && (
                  <button
                    type="button"
                    onClick={() => setAvatarPickerOpen((v) => !v)}
                    className="ctp-btn-secondary min-h-[38px] px-3 py-1.5 text-xs"
                  >
                    <Smile className="w-3.5 h-3.5" />
                    <span>{avatarPickerOpen ? "Close" : "Avatar"}</span>
                  </button>
                )}
              </div>
            </div>

            {avatarPickerOpen && self && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Switch Your Avatar
                </div>
                <AvatarPicker
                  value={self.avatarId ?? "initials"}
                  initialsPreview={self.initials}
                  compact
                  onChange={async (id) => {
                    const res = await updateAvatar(id);
                    if (!res.ok) {
                      showToast(res.error, "error");
                    } else {
                      void syncAvatar(id);
                      setAvatarPickerOpen(false);
                    }
                  }}
                />
              </div>
            )}

            <div className="space-y-2" data-testid="lobby-player-list">
              {room.players.map((player) => {
                const targetUid = player.userId ?? null;
                const canAddFriend = Boolean(
                  user && player.id !== room.selfId && targetUid && targetUid !== user.id
                );
                const friendStatus =
                  targetUid && friendUserIds.has(targetUid)
                    ? "friend"
                    : targetUid && pendingFriendUserIds.has(targetUid)
                      ? "pending"
                      : "none";
                return (
                  <PlayerChip
                    key={player.id}
                    player={player}
                    isSelf={player.id === room.selfId}
                    canAddFriend={canAddFriend}
                    friendStatus={friendStatus}
                    onAddFriend={
                      canAddFriend && targetUid
                        ? () => void handleAddRoomFriend(targetUid, player.nickname)
                        : undefined
                    }
                    canKick={isHost && player.id !== room.selfId}
                    onKick={async () => {
                      const res = await kickPlayer(player.id);
                      if (!res.ok) showToast(res.error, "error");
                    }}
                  />
                );
              })}
              {(() => {
                const configuredMax = Number(room.settings.maxPlayers);
                const maxSlots =
                  Number.isInteger(configuredMax) &&
                  configuredMax >= currentGame.minPlayers &&
                  configuredMax <= currentGame.maxPlayers
                    ? configuredMax
                    : 0;
                const openCount = Math.max(0, maxSlots - room.players.length);
                return Array.from({ length: openCount }).map((_, idx) => (
                  <div
                    key={`open-slot-${idx}`}
                    data-testid="lobby-open-slot"
                    className="px-3.5 py-2.5 rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)]/60 text-xs text-[var(--muted)] flex items-center justify-between"
                  >
                    <span>Open Player Slot #{room.players.length + idx + 1}</span>
                    <span className="font-mono-tabular">Waiting…</span>
                  </div>
                ));
              })()}
            </div>
          </div>

          <div className="ctp-card space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Lobby Chat</h3>
            </div>
            <div className="h-32 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-1.5 text-sm">
              {room.chat.length === 0 ? (
                <p className="text-xs text-[var(--muted)]">Say hello while everyone joins.</p>
              ) : (
                room.chat.map((m) => {
                  const matched = matchDefaultComment(m.text);
                  const commentTheme = matched ? getCommentTheme(matched) : null;
                  return (
                    <div key={m.id} className="leading-snug flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold">{m.nickname}:</span>
                      {commentTheme ? (
                        <motion.span
                          initial={{ scale: 0.78, opacity: 0.6 }}
                          animate={{ scale: [0.85, 1.08, 1], opacity: 1 }}
                          transition={{ duration: 0.35, ease: "easeOut" }}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border text-xs font-bold ${commentTheme.chatBadgeClasses}`}
                        >
                          <DefaultCommentIcon label={commentTheme.label} className="w-3 h-3" />
                          <span>{m.text}</span>
                        </motion.span>
                      ) : (
                        <span className="break-words">{m.text}</span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
            <form onSubmit={handleChatSubmit} className="flex gap-2">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                maxLength={200}
                placeholder="Type a message..."
                aria-label="Chat message"
                className="ctp-input flex-1 min-w-0"
              />
              <button
                type="submit"
                disabled={!chatInput.trim()}
                className="ctp-btn-primary shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            </form>
            <ReactionBar />
          </div>

          <Scoreboard
            entries={room.sessionScores}
            selfId={room.selfId}
            title="Session Scoreboard"
          />
        </div>

        {/* Right Column: Game Info + Start + Settings */}
        <div className="lg:col-span-7 min-w-0 space-y-6">
          <div className="ctp-card space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs uppercase tracking-wider text-[var(--muted)] font-semibold">
                  Selected Game
                </div>
                <h2 className="text-2xl font-semibold tracking-tight mt-0.5">
                  {currentGame.name}
                </h2>
                <p className="text-sm text-[var(--muted)] mt-1">{currentGame.description}</p>
              </div>
              <span className="text-xs font-mono-tabular px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]">
                {currentGame.minPlayers}-{currentGame.maxPlayers} players
              </span>
            </div>

            {isHost && room.availableGames.length > 1 && (
              <div className="pt-3 border-t border-[var(--border)]">
                <div
                  className={`spring-switch-card ${
                    switchGameOpen ? "expanded" : ""
                  } rounded-xl border border-[var(--border)] bg-[var(--bg)]`}
                >
                  <button
                    type="button"
                    aria-expanded={switchGameOpen}
                    onClick={() => setSwitchGameOpen((o) => !o)}
                    className="w-full h-[62px] px-3.5 flex items-center justify-between gap-3 text-left cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--muted)]">
                        Switch Game (Host)
                      </div>
                      <div className="text-sm font-medium truncate">
                        {currentGame.name} ({currentGame.minPlayers}-{currentGame.maxPlayers} players)
                      </div>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-[var(--muted)] shrink-0 transition-transform duration-300 ${
                        switchGameOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  <div className="h-[154px] overflow-y-auto border-t border-[var(--border)] p-1.5 space-y-1">
                    {room.availableGames.map((g) => {
                      const active = g.id === room.selectedGameId;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={async () => {
                            setSwitchGameOpen(false);
                            if (g.id === room.selectedGameId) return;
                            const res = await selectGame(g.id);
                            if (!res.ok) showToast(res.error, "error");
                          }}
                          className={`w-full px-3 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? "bg-[var(--surface)] text-[var(--text)] font-semibold"
                              : "text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                          }`}
                        >
                          <span className="truncate">
                            {g.name} ({g.minPlayers}-{g.maxPlayers} players)
                          </span>
                          {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {isHost ? (
              <div className="space-y-2 pt-2 border-t border-[var(--border)]">
                <button
                  type="button"
                  disabled={Boolean(startDisabledReason)}
                  onClick={handleStart}
                  className="btn fx-26 w-full !rounded-xl"
                >
                  <span className="btn-label">
                    <Play className="w-4 h-4" />
                    <span>Start {currentGame.name}</span>
                  </span>
                </button>
                {startDisabledReason && (
                  <p
                    className="text-xs text-center text-[var(--muted)]"
                    data-testid="start-disabled-reason"
                  >
                    {startDisabledReason}
                  </p>
                )}
              </div>
            ) : (
              <div className="pt-2 border-t border-[var(--border)] flex items-center gap-3 text-sm text-[var(--muted)]">
                <HelixLoader className="shrink-0 scale-75" />
                <p>
                  Waiting for the host to start <strong>{currentGame.name}</strong>...
                </p>
              </div>
            )}
          </div>

          {isHost ? (
            <SettingsComponent
              meta={currentGame}
              settings={room.settings}
              isHost={isHost}
              onChange={async (patch) => {
                const res = await updateSettings(patch);
                if (!res.ok) showToast(res.error, "error");
              }}
            />
          ) : (
            <div className="ctp-card p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h3 className="text-base font-semibold tracking-tight">Game Settings</h3>
                  <p className="text-sm text-[var(--muted)]">
                    Waiting for the host to set up <strong>{currentGame.name}</strong> and start the match.
                  </p>
                </div>
                <HelixLoader className="shrink-0 scale-75 mt-0.5" />
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs text-[var(--muted)] space-y-1">
                <div>
                  <span className="font-semibold text-[var(--text)]">Game:</span> {currentGame.name}
                </div>
                <div>
                  <span className="font-semibold text-[var(--text)]">Players:</span> {room.players.length}/{currentGame.maxPlayers}
                </div>
              </div>
              <div className="space-y-2 pt-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                  Ask Host to Modify
                </p>
                <div className="flex flex-wrap gap-2">
                  {[
                    "Can we change the settings?",
                    "Can we switch the game?",
                    "Ready when you are!",
                  ].map((msg) => (
                    <button
                      key={msg}
                      type="button"
                      onClick={() => {
                        void sendChat(msg);
                        showToast("Sent request to host in chat", "success");
                      }}
                      className="ctp-btn-secondary min-h-[34px] px-3 text-xs"
                    >
                      {msg}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <HowToPlayModal
        open={howToOpen}
        onClose={() => setHowToOpen(false)}
        gameName={currentGame.name}
        info={currentGame.howToPlay}
      />
    </div>
  );
}
