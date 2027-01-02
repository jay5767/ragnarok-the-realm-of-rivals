import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, Flame, Heart, HelpCircle, LogOut, Send, Skull, X, Zap } from "lucide-react";
import type { RoomPlayer } from "@ctp/shared";
import type { GamePlayProps } from "../../registry/GameRegistry";
import { useSocket } from "../../context/SocketContext";
import { useSound } from "../../context/SoundContext";
import { CountdownRing } from "../../components/CountdownRing";
import { PlayerAvatar } from "../../components/PlayerAvatar";
import { PlayerChip } from "../../components/PlayerChip";
import { HowToPlayModal } from "../../components/HowToPlayModal";
import { WordChainReactorArt } from "../../components/GameArtwork";

interface WordHistoryItem {
  id: string;
  playerId: string;
  nickname: string;
  word: string;
  round: number;
  responseMs: number;
}

interface WordChainView {
  mode: string;
  modeLabel: string;
  letterRule?: "last_letter" | "random";
  activeVariant: string;
  isEliminationMode: boolean;
  chainRound?: number;
  timerDecayEnabled?: boolean;
  eliminationRound: number;
  turnsPerRound: number;
  roundTurnsTaken: Record<string, number>;
  roundScore: Record<string, number>;
  aliveIds: string[];
  totalPlayers: number;
  lives: Record<string, number>;
  maxLives: number;
  activePlayerId: string;
  nextPlayerId: string | null;
  turnDeadline: number;
  turnTotalSec: number;
  previousWord: string | null;
  requiredStartLetter: string | null;
  minLength: number;
  totalWords: number;
  bannedLetters: string[];
  requiredContainLetter: string | null;
  bannerMessage: string | null;
  livePreviewText: string;
  liveTypingPreviewEnabled: boolean;
  history: WordHistoryItem[];
  totalLetters: Record<string, number>;
  participants?: RoomPlayer[];
  autoJoinQueueIds?: string[];
  vsBot?: boolean;
  circularTable?: boolean;
}

export default function WordChainPlay({ room, sendAction }: GamePlayProps) {
  const { leaveRoom, getServerNow } = useSocket();
  const { playSound } = useSound();
  const view = room.gameView as WordChainView | null;

  const [wordInput, setWordInput] = useState("");
  const [rejectReason, setRejectReason] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [howToOpen, setHowToOpen] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(view?.turnTotalSec ?? 15);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const trailEndRef = useRef<HTMLDivElement | null>(null);

  const gameMeta = room.availableGames.find((g) => g.id === "word-chain");
  const isMyTurn = Boolean(view && view.activePlayerId === room.selfId);

  useEffect(() => {
    if (!view?.turnDeadline) {
      setSecondsLeft(view?.turnTotalSec ?? 15);
      return;
    }
    const update = () => {
      const rem = Math.max(0, Math.ceil((view.turnDeadline! - getServerNow()) / 1000));
      setSecondsLeft(rem);
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [view?.turnDeadline, view?.turnTotalSec, getServerNow]);

  useEffect(() => {
    setWordInput("");
    setRejectReason(null);
    if (isMyTurn) {
      inputRef.current?.focus({ preventScroll: true });
    }
  }, [view?.activePlayerId, view?.totalWords, isMyTurn]);

  useEffect(() => {
    trailEndRef.current?.scrollIntoView({ behavior: "smooth", inline: "end", block: "nearest" });
  }, [view?.history.length]);

  if (!view) {
    return (
      <div className="ctp-container py-12">
        <div className="ctp-card text-center text-sm text-[var(--muted)]">
          Booting Word Reactor...
        </div>
      </div>
    );
  }

  const participants =
    view.participants && view.participants.length > 0 ? view.participants : room.players;
  const activePlayer = participants.find((p) => p.id === view.activePlayerId);
  const nextPlayer = view.nextPlayerId
    ? participants.find((p) => p.id === view.nextPlayerId)
    : null;
  const isSpectator = !participants.some((p) => p.id === room.selfId);
  const isAutoJoinQueued = Boolean(view.autoJoinQueueIds?.includes(room.selfId));
  const activeIdx = Math.max(0, participants.findIndex((p) => p.id === view.activePlayerId));
  const activeAngleDeg =
    participants.length > 0 ? (activeIdx / participants.length) * 360 - 90 : -90;

  // Live pre-submit rule indicators for the active player
  const cleaned = wordInput.trim();
  const upper = cleaned.toUpperCase();
  const startOk =
    !view.requiredStartLetter || (upper.length > 0 && upper[0] === view.requiredStartLetter);
  const lenOk = cleaned.length >= view.minLength;
  const bannedHit = view.bannedLetters.find((b) => upper.includes(b));
  const containOk =
    !view.requiredContainLetter || upper.includes(view.requiredContainLetter);
  const lengthPct = Math.min(100, Math.round((cleaned.length / Math.max(1, view.minLength)) * 100));

  const handleInputChange = (val: string) => {
    setWordInput(val);
    setRejectReason(null);
    if (isMyTurn && view.liveTypingPreviewEnabled) {
      void sendAction("typing_preview", { text: val });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isMyTurn || submitting) return;
    setSubmitting(true);
    const res = await sendAction("submit_word", { word: wordInput });
    setSubmitting(false);
    if (!res.ok) {
      playSound("error");
      setRejectReason(res.error ?? "Invalid word");
      setShakeKey((k) => k + 1);
      inputRef.current?.focus();
      return;
    }
    playSound("success");
    setWordInput("");
    setRejectReason(null);
  };

  return (
    <div className="ctp-container py-6 space-y-6">
      {/* Vibrant Emerald / Amber Arcade Header */}
      <div className="rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 via-cyan-500/10 to-amber-500/15 p-5 flex items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular uppercase tracking-wider">
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-white font-semibold">
              Word Chain
            </span>
            <span className="px-2.5 py-0.5 rounded-full border border-amber-500/40 bg-amber-500/15 font-semibold">
              {view.modeLabel}
            </span>
            {view.letterRule === "random" && view.mode !== "chosen_letter" && view.mode !== "random_letter" && (
              <span className="px-2.5 py-0.5 rounded-full border border-cyan-500/40 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 font-semibold">
                Random Letter
              </span>
            )}
            <span className="text-[var(--muted)] font-semibold">
              · Round {view.isEliminationMode ? view.eliminationRound : view.chainRound ?? 1}
            </span>
            {view.totalWords > 0 && (
              <motion.span
                key={view.totalWords}
                initial={{ scale: 1.25 }}
                animate={{ scale: 1 }}
                className="px-2.5 py-0.5 rounded-full bg-amber-500 text-black font-bold inline-flex items-center gap-1"
              >
                <Flame className="w-3 h-3" /> Chain ×{view.totalWords}
              </motion.span>
            )}
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            {isMyTurn ? "Your Turn — Link a Word!" : `${activePlayer?.nickname ?? "Player"}'s Turn`}
          </h1>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <CountdownRing
            deadline={view.turnDeadline}
            totalSeconds={view.turnTotalSec}
            size={64}
          />
          <button
            type="button"
            onClick={() => setHowToOpen(true)}
            aria-label="How to Play"
            className="ctp-btn-secondary min-h-[44px] min-w-[44px] p-0"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={async () => {
              await leaveRoom();
              window.location.href = "/";
            }}
            aria-label="Leave room"
            className="ctp-btn-secondary min-h-[44px] min-w-[44px] p-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mode / Constraint Banner */}
      {(view.bannerMessage || view.bannedLetters.length > 0 || view.requiredContainLetter) && (
        <div
          role="status"
          data-testid="wordchain-banner"
          className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
        >
          <div className="flex items-center gap-2 font-medium">
            <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
            <span>{view.bannerMessage}</span>
          </div>
          <div className="flex items-center gap-2 font-mono-tabular text-xs">
            {view.bannedLetters.length > 0 && (
              <span className="px-2.5 py-1 rounded-lg border border-rose-500/50 bg-rose-500/10 text-rose-500 font-bold">
                Banned: {view.bannedLetters.join(" ")}
              </span>
            )}
            {view.requiredContainLetter && (
              <span className="px-2.5 py-1 rounded-lg border border-emerald-500 bg-emerald-500/15 font-bold">
                Must include: {view.requiredContainLetter}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Horizontal Animated Chain Conveyor */}
      <div className="ctp-card-solid p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono-tabular">
          <span className="font-semibold uppercase tracking-wider text-emerald-500 flex items-center gap-1.5">
            <Flame className="w-3.5 h-3.5" /> Live Chain Track
          </span>
          <div className="flex flex-wrap items-center gap-4 text-[var(--muted)]">
            <span>
              Turn: <strong className="text-[var(--text)]">{activePlayer?.nickname ?? "—"}</strong>{" "}
              (Next: {nextPlayer?.nickname ?? "Random"})
            </span>
            <span>
              Alive:{" "}
              <strong className="text-[var(--text)]">
                {view.aliveIds.length}/{view.totalPlayers}
              </strong>
            </span>
            <span>
              Total Words:{" "}
              <strong data-testid="wordchain-total-words" className="text-[var(--text)]">
                {view.totalWords}
              </strong>
            </span>
          </div>
        </div>

        <div
          data-testid="wordchain-history"
          className="flex items-center gap-2 overflow-x-auto pb-1"
        >
          {view.history.length === 0 ? (
            <span className="text-xs text-[var(--muted)] py-1.5">
              Waiting for the opening link...
            </span>
          ) : (
            <AnimatePresence initial={false}>
              {view.history.map((item, idx) => (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, scale: 0.88, x: 10 }}
                  animate={{ opacity: 1, scale: 1, x: 0 }}
                  transition={{ duration: 0.2, ease: "easeOut" }}
                  className="flex items-center gap-2 shrink-0"
                >
                  <div className="px-3.5 py-2 rounded-xl border border-emerald-500/40 bg-gradient-to-r from-emerald-500/10 to-cyan-500/10 font-mono-tabular text-sm">
                    <span className="text-[10px] text-[var(--muted)] mr-1.5">#{idx + 1}</span>
                    <span className="font-semibold">{item.word.slice(0, -1)}</span>
                    <span className="font-bold text-amber-500 underline underline-offset-4">
                      {item.word.slice(-1).toUpperCase()}
                    </span>
                    <span className="text-[11px] text-[var(--muted)] ml-2">
                      ({item.nickname})
                    </span>
                  </div>
                  <span className="text-emerald-500 font-bold text-xs">→</span>
                </motion.div>
              ))}
            </AnimatePresence>
          )}
          <div ref={trailEndRef} />
        </div>
      </div>

      {/* Optional JKLM-Style Circular Table Ring OR Classic Reactor Arena */}
      {view.circularTable ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-[var(--surface)] to-amber-500/10 p-4 sm:p-6 space-y-6">
          <div
            data-testid="wordchain-circular-ring"
            className="relative mx-auto w-full max-w-[640px] h-[340px] sm:h-[400px] rounded-3xl border border-white/10 bg-[#14161d]/75 dark:bg-[#0d0f15]/85 overflow-hidden select-none"
          >
            {/* Subtle orbital ring */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[230px] h-[230px] sm:w-[290px] sm:h-[290px] rounded-full border border-dashed border-emerald-500/25"
            />

            {/* Rotating Turn Arrow pointing at active player */}
            <motion.div
              aria-hidden="true"
              animate={{ rotate: activeAngleDeg }}
              transition={{ type: "spring", stiffness: 260, damping: 24 }}
              className="pointer-events-none absolute left-1/2 top-1/2 w-0 h-0 z-10"
            >
              <div className="relative flex items-center">
                <div className="w-[74px] sm:w-[98px] h-1.5 rounded-full bg-gradient-to-r from-amber-400/20 via-amber-400 to-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.7)]" />
                <div
                  style={{
                    width: 0,
                    height: 0,
                    borderTop: "8px solid transparent",
                    borderBottom: "8px solid transparent",
                    borderLeft: "14px solid #fbbf24",
                  }}
                />
              </div>
            </motion.div>

            {/* Center Word Reactor Prompt */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center gap-1.5">
              <div className="scale-[0.72] sm:scale-[0.82] origin-center">
                <WordChainReactorArt letter={view.requiredStartLetter ?? "*"} />
              </div>
              <div className="flex items-center gap-1.5 text-[10px] sm:text-xs font-mono-tabular">
                <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 font-bold inline-flex items-center gap-1">
                  <Zap className="w-3 h-3" /> Min {view.minLength}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white/10 border border-white/15 text-slate-200 font-semibold">
                  {view.turnTotalSec}s
                </span>
              </div>
            </div>

            {/* Player Seats Around the Ring */}
            {participants.map((p, idx) => {
              const angleRad = ((idx / Math.max(1, participants.length)) * 360 - 90) * (Math.PI / 180);
              const rx = participants.length <= 4 ? 35 : 38;
              const ry = participants.length <= 4 ? 35 : 38;
              const leftPct = 50 + rx * Math.cos(angleRad);
              const topPct = 50 + ry * Math.sin(angleRad);
              const isAlive = view.aliveIds.includes(p.id);
              const playerLives = view.lives[p.id] ?? 0;
              const isActive = view.activePlayerId === p.id;
              const typedText = isActive
                ? isMyTurn
                  ? wordInput.replace(/[^A-Za-z]/g, "").toUpperCase()
                  : view.livePreviewText.toUpperCase()
                : "";

              return (
                <div
                  key={p.id}
                  style={{ left: `${leftPct}%`, top: `${topPct}%`, transform: "translate(-50%, -50%)" }}
                  className={`absolute z-20 flex flex-col items-center gap-0.5 transition-opacity ${
                    !isAlive ? "opacity-55" : ""
                  }`}
                >
                  <div className="flex items-center justify-center gap-0.5 min-h-[16px]">
                    {!isAlive ? (
                      <span
                        title="Eliminated"
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-500/50 text-rose-300 text-[10px] font-bold"
                      >
                        <Skull className="w-3 h-3" />
                      </span>
                    ) : !view.isEliminationMode ? (
                      Array.from({ length: view.maxLives }).map((_, i) => (
                        <Heart
                          key={i}
                          className={`w-3.5 h-3.5 ${
                            i < playerLives
                              ? "fill-rose-500 text-rose-500 drop-shadow-[0_0_4px_rgba(244,63,94,0.65)]"
                              : "text-slate-600"
                          }`}
                        />
                      ))
                    ) : (
                      <span className="px-1.5 py-0.5 rounded-full bg-white/10 text-[9px] font-mono-tabular text-slate-200 font-bold">
                        {view.roundScore[p.id] ?? 0} pts
                      </span>
                    )}
                  </div>

                  <div
                    className={`rounded-full p-0.5 transition-all ${
                      isActive
                        ? "ring-2 ring-emerald-400 bg-emerald-500/25 shadow-[0_0_18px_rgba(16,185,129,0.6)] scale-110"
                        : "ring-1 ring-white/20 bg-slate-900/60"
                    }`}
                  >
                    <PlayerAvatar
                      avatarId={p.avatarId}
                      initials={p.nickname.slice(0, 2).toUpperCase()}
                      size="sm"
                      animated={false}
                    />
                  </div>

                  <div className="px-2 py-0.5 rounded-full bg-slate-950/85 border border-white/15 text-[10px] sm:text-[11px] font-semibold text-white whitespace-nowrap max-w-[112px] truncate">
                    {p.nickname}
                    {p.id === room.selfId ? " (You)" : ""}
                  </div>

                  {isActive && (
                    <div
                      data-testid="wordchain-avatar-keystrokes"
                      className="min-h-[18px] px-2 py-0.5 rounded-md bg-black/75 border border-emerald-500/40 font-mono-tabular text-[11px] sm:text-xs font-bold tracking-wider whitespace-nowrap max-w-[150px] truncate"
                    >
                      {view.liveTypingPreviewEnabled ? (
                        typedText.length > 0 ? (
                          typedText.split("").map((ch, cIdx) => {
                            const isStartMatch =
                              cIdx === 0 &&
                              view.requiredStartLetter &&
                              ch === view.requiredStartLetter.toUpperCase();
                            const isContainMatch =
                              view.requiredContainLetter &&
                              ch === view.requiredContainLetter.toUpperCase();
                            return (
                              <span
                                key={cIdx}
                                className={
                                  isStartMatch || isContainMatch
                                    ? "text-emerald-400 font-black"
                                    : "text-slate-200"
                                }
                              >
                                {ch}
                              </span>
                            );
                          })
                        ) : (
                          <span className="text-slate-400 font-normal text-[10px]">typing…</span>
                        )
                      ) : (
                        <span className="text-emerald-300 text-[10px]">up now</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* Classic Centerpiece Word Reactor Arena (Default) */
        <div className="rounded-2xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-[var(--surface)] to-amber-500/10 p-6 sm:p-8 flex flex-col md:flex-row items-center gap-8">
          <WordChainReactorArt letter={view.requiredStartLetter ?? "*"} />

          <div className="flex-1 w-full min-w-0 space-y-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                <span className="px-2.5 py-1 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 font-semibold inline-flex items-center gap-1">
                  <Zap className="w-3.5 h-3.5" /> Min {view.minLength} letters
                </span>
                <span className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]">
                  {view.turnTotalSec}s timer
                </span>
                {view.previousWord && (
                  <span className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg)]">
                    Previous: {view.previousWord.slice(0, -1)}
                    <strong className="text-amber-500">
                      {view.previousWord.slice(-1).toUpperCase()}
                    </strong>
                  </span>
                )}
              </div>
              <p className="text-sm text-[var(--muted)] pt-1">
                {view.requiredStartLetter
                  ? `Your word must start with ${view.requiredStartLetter} and include at least ${view.minLength} letters.`
                  : `Start with any non-banned letter and include at least ${view.minLength} letters.`}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Word Submission Controls */}
        <div className="max-w-2xl mx-auto w-full space-y-4">
          {/* Prominent In-Game Timer (.ld-clock) + Main Rule Points */}
          <div className="rounded-2xl border border-emerald-500/35 bg-[var(--surface)] px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-sm">
            <div
              className={`flex items-center gap-3 ${
                secondsLeft <= 3
                  ? "text-rose-500"
                  : secondsLeft <= 6
                    ? "text-amber-500"
                    : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              <div className="ld-clock scale-[0.85] origin-center" aria-hidden="true" />
              <div className="leading-tight">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                  Turn Timer
                </div>
                <div className="font-mono-tabular text-xl font-black">
                  {secondsLeft}s
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-mono-tabular">
              {view.previousWord && (
                <span className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] font-semibold">
                  Prev: {view.previousWord.slice(0, -1)}
                  <strong className="text-amber-500">
                    {view.previousWord.slice(-1).toUpperCase()}
                  </strong>
                </span>
              )}
              <span className="px-3 py-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 font-extrabold text-emerald-700 dark:text-emerald-300">
                {view.requiredStartLetter
                  ? `Word should start with "${view.requiredStartLetter}"`
                  : "Any non-banned letter"}
              </span>
              <span className="px-2.5 py-1 rounded-lg border border-amber-500/40 bg-amber-500/15 font-bold text-amber-700 dark:text-amber-300">
                Min {view.minLength} letters
              </span>
              {view.requiredContainLetter && (
                <span className="px-2.5 py-1 rounded-lg border border-cyan-500/40 bg-cyan-500/15 font-bold text-cyan-700 dark:text-cyan-300">
                  Must include &quot;{view.requiredContainLetter}&quot;
                </span>
              )}
              {view.bannedLetters.length > 0 && (
                <span className="px-2.5 py-1 rounded-lg border border-rose-500/40 bg-rose-500/15 font-bold text-rose-600 dark:text-rose-300">
                  Banned: {view.bannedLetters.join(" ")}
                </span>
              )}
            </div>
          </div>

          {isMyTurn ? (
            <motion.form
              key={shakeKey}
              animate={shakeKey > 0 ? { x: [0, -8, 8, -5, 5, 0] } : undefined}
              transition={{ duration: 0.22, ease: "easeOut" }}
              onSubmit={handleSubmit}
              className="space-y-3"
            >
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  ref={inputRef}
                  type="text"
                  value={wordInput}
                  onChange={(e) => handleInputChange(e.target.value)}
                  placeholder={
                    view.requiredStartLetter
                      ? `Type word starting with ${view.requiredStartLetter}...`
                      : "Type a word..."
                  }
                  autoComplete="off"
                  spellCheck={false}
                  aria-label="Word Chain answer"
                  className="ctp-input flex-1 min-w-0 font-mono-tabular text-lg"
                />
                <button
                  type="submit"
                  disabled={submitting || !wordInput.trim()}
                  className="ctp-btn-primary sm:w-36 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span>Submit</span>
                </button>
              </div>

              {/* Live Interactive Rule Checklist + Length Gauge */}
              <div className="space-y-2">
                <div className="h-1.5 rounded-full bg-[var(--bg)] overflow-hidden border border-[var(--border)]">
                  <motion.div
                    className={`h-full ${lenOk ? "bg-emerald-500" : "bg-amber-500"}`}
                    animate={{ width: `${lengthPct}%` }}
                    transition={{ duration: 0.15 }}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono-tabular">
                  {view.requiredStartLetter && (
                    <span
                      className={`px-2.5 py-1 rounded-lg border inline-flex items-center gap-1 ${
                        cleaned.length === 0
                          ? "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]"
                          : startOk
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                          : "border-rose-500/40 bg-rose-500/10 text-rose-500"
                      }`}
                    >
                      {cleaned.length > 0 && (startOk ? <Check className="w-3 h-3" /> : <X className="w-3 h-3" />)}
                      Starts with {view.requiredStartLetter}
                    </span>
                  )}
                  <span
                    className={`px-2.5 py-1 rounded-lg border inline-flex items-center gap-1 ${
                      lenOk
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                        : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]"
                    }`}
                  >
                    {lenOk && <Check className="w-3 h-3" />}
                    {cleaned.length}/{view.minLength} letters
                  </span>
                  {view.bannedLetters.length > 0 && (
                    <span
                      className={`px-2.5 py-1 rounded-lg border inline-flex items-center gap-1 ${
                        bannedHit
                          ? "border-rose-500/40 bg-rose-500/10 text-rose-500"
                          : "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                      }`}
                    >
                      {bannedHit ? <X className="w-3 h-3" /> : <Check className="w-3 h-3" />}
                      {bannedHit ? `Banned: ${bannedHit}` : "No banned letters"}
                    </span>
                  )}
                  {view.requiredContainLetter && (
                    <span
                      className={`px-2.5 py-1 rounded-lg border inline-flex items-center gap-1 ${
                        containOk
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300"
                          : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)]"
                      }`}
                    >
                      {containOk && <Check className="w-3 h-3" />}
                      Includes {view.requiredContainLetter}
                    </span>
                  )}
                </div>
              </div>

              {rejectReason && (
                <p
                  role="alert"
                  data-testid="wordchain-reject-reason"
                  className="text-sm font-semibold text-rose-500"
                >
                  {rejectReason}
                </p>
              )}
            </motion.form>
          ) : (
            <div className="rounded-xl border border-emerald-500/30 bg-[var(--bg)] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs uppercase tracking-wider text-[var(--muted)]">
                  {activePlayer?.nickname ?? "Player"} is up
                </div>
                {view.liveTypingPreviewEnabled && (
                  <div
                    data-testid="wordchain-live-preview"
                    className="font-mono-tabular text-lg font-semibold text-emerald-500 min-h-[26px]"
                  >
                    {view.livePreviewText || (
                      <span className="text-[var(--muted)] font-normal text-sm">
                        Waiting for keystrokes
                      </span>
                    )}
                  </div>
                )}
              </div>
              {isSpectator && (
                <button
                  type="button"
                  data-testid="wordchain-auto-join-btn"
                  onClick={() => void sendAction("toggle_auto_join")}
                  className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold border transition cursor-pointer ${
                    isAutoJoinQueued
                      ? "bg-emerald-600 border-emerald-500 text-white shadow-sm"
                      : "bg-emerald-500/15 border-emerald-500/45 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25"
                  }`}
                >
                  {isAutoJoinQueued ? "✓ Auto-Join Queued" : "Auto-Join Next Round"}
                </button>
              )}
            </div>
          )}
        </div>

      {/* Spectator Auto-Join Bar when not in active turn box */}
      {isSpectator && isMyTurn === false && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs">
          <span className="text-[var(--muted)]">
            Spectating current match
            {view.autoJoinQueueIds && view.autoJoinQueueIds.length > 0
              ? ` · ${view.autoJoinQueueIds.length} queued for next round`
              : ""}
          </span>
        </div>
      )}

      {/* Classic Bottom Arcade Player Cards (Default when Circular Table Ring is off) */}
      {!view.circularTable && (
        <footer className="border-t border-[var(--border)] pt-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {participants.map((p) => {
              const isAlive = view.aliveIds.includes(p.id);
              const playerLives = view.lives[p.id] ?? 0;
              const isActive = view.activePlayerId === p.id;
              const elimBadge = view.isEliminationMode
                ? `R${view.eliminationRound} score: ${view.roundScore[p.id] ?? 0}`
                : undefined;

              return (
                <div
                  key={p.id}
                  className={`rounded-xl p-1 transition-all ${
                    isActive ? "ring-2 ring-emerald-500 bg-emerald-500/5" : ""
                  }`}
                >
                  <PlayerChip
                    player={p}
                    isSelf={p.id === room.selfId}
                    eliminated={!isAlive}
                    score={view.totalLetters[p.id] ?? 0}
                    extraBadge={isActive ? "Active turn" : elimBadge}
                  />
                  {!view.isEliminationMode && (
                    <div className="flex items-center gap-1.5 px-3 pt-1.5" aria-label={`${playerLives} lives`}>
                      {!isAlive ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-500">
                          <Skull className="w-3.5 h-3.5" /> Eliminated
                        </span>
                      ) : (
                        Array.from({ length: view.maxLives }).map((_, i) => (
                          <motion.div
                            key={i}
                            animate={
                              i < playerLives && isActive
                                ? { scale: [1, 1.18, 1] }
                                : undefined
                            }
                            transition={{ duration: 1.1, repeat: Infinity }}
                          >
                            <Heart
                              className={`w-4 h-4 ${
                                i < playerLives
                                  ? "fill-rose-500 text-rose-500"
                                  : "text-[var(--border)]"
                              }`}
                            />
                          </motion.div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </footer>
      )}

      {gameMeta && (
        <HowToPlayModal
          open={howToOpen}
          onClose={() => setHowToOpen(false)}
          gameName={gameMeta.name}
          info={gameMeta.howToPlay}
        />
      )}
    </div>
  );
}
