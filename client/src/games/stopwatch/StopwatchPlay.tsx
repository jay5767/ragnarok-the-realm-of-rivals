import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, EyeOff, HelpCircle, LogOut, RotateCcw, Send, Square } from "lucide-react";
import { PLANNED_GAME_CATALOG } from "@ctp/shared";
import type { GamePlayProps } from "../../registry/GameRegistry";
import { useSocket } from "../../context/SocketContext";
import { useSound } from "../../context/SoundContext";
import { HowToPlayModal } from "../../components/HowToPlayModal";

type StopwatchMode =
  | "target"
  | "guess_the_time"
  | "free_form"
  | "exact_time"
  | "ladder"
  | "bullseye"
  | "dont_go_over"
  | "knockout"
  | "relay"
  | "timer_imposter";

interface AttemptRecord {
  playerId: string;
  nickname: string;
  elapsedSec: number;
  targetSec: number;
  deltaSec: number;
  absErrorSec: number;
  pointsAwarded: number;
  hitLabel?: string;
  timedOut?: boolean;
}

interface StopwatchView {
  mode: StopwatchMode;
  modeLabel: string;
  isTurnBased: boolean;
  showLiveCount?: boolean;
  passThePhone?: boolean;
  radialDial?: boolean;
  isImposter?: boolean;
  imposterId?: string | null;
  imposterVotes?: Record<string, string>;
  phase: "ATTEMPT" | "GUESS_INPUT" | "IMPOSTER_VOTE" | "REVEAL" | "FREE_FORM";
  round: number;
  totalRounds: number;
  targetSec: number | null;
  activePlayerId: string | null;
  runningIds: string[];
  submittedIds: string[];
  isMyClockRunning: boolean;
  myAttempt: AttemptRecord | null;
  runnerId: string | null;
  runnerElapsedSec: number | null;
  myGuess: number | null;
  guessedIds: string[];
  dontGoOverLimitSec: number;
  dontGoOverTotalSec: number | null;
  freeFormRunning: boolean;
  freeFormStartedAt: number | null;
  freeFormAccumulatedMs: number | null;
  freeFormHidden: boolean;
  scores: Record<string, number>;
  reveal: {
    title: string;
    subtitle: string;
    attempts: AttemptRecord[];
    winnerIds: string[];
  } | null;
}

function formatLedTime(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec) || sec < 0) return "--:--.--";
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const secs = Math.floor(rem);
  const cs = Math.floor((rem - secs) * 100 + 0.0001);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(cs).padStart(2, "0")}`;
}

function formatDeltaBadge(deltaSec: number): { value: string; tag: string; tone: "exact" | "over" | "under" } {
  if (Math.abs(deltaSec) < 0.005) {
    return { value: "0.00", tag: "EXACT", tone: "exact" };
  }
  if (deltaSec > 0) {
    return { value: `+${deltaSec.toFixed(2)}`, tag: "OVER", tone: "over" };
  }
  return { value: deltaSec.toFixed(2), tag: "UNDER", tone: "under" };
}

export default function StopwatchPlay({ room, sendAction }: GamePlayProps) {
  const navigate = useNavigate();
  const { leaveRoom } = useSocket();
  const { soundOn, sfxVolume } = useSound();
  const view = room.gameView as StopwatchView | undefined;
  const gameMeta = PLANNED_GAME_CATALOG.find((g) => g.id === "stopwatch");

  const [howToOpen, setHowToOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveSec, setLiveSec] = useState(0);
  const [guessInput, setGuessInput] = useState("");
  const [optimisticState, setOptimisticState] = useState<"idle" | "running" | "stopped">("idle");
  const [optimisticStoppedSec, setOptimisticStoppedSec] = useState<number | null>(null);

  const clientStartPerfRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const actionLockRef = useRef(false);

  const playSimpleClick = useCallback(() => {
    if (!soundOn || sfxVolume <= 0) return;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new Ctx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        void ctx.resume();
      }
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(1050, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.016);
      const vol = Math.min(1, Math.max(0.05, sfxVolume)) * 0.28;
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.018);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.02);
    } catch {
      // ignore audio errors
    }
  }, [soundOn, sfxVolume]);

  const isHost = room.players.some((p) => p.id === room.selfId && p.isHost);

  // Reset local timer state on new round/phase
  useEffect(() => {
    setErrorMsg(null);
    actionLockRef.current = false;
    setOptimisticState("idle");
    setOptimisticStoppedSec(null);
    if (!view?.isMyClockRunning && !view?.freeFormRunning) {
      clientStartPerfRef.current = null;
      setLiveSec(0);
    }
  }, [view?.round, view?.phase]);

  // Clear optimistic running once server confirms attempt or running state
  useEffect(() => {
    if (view?.myAttempt) {
      setOptimisticState("stopped");
      setOptimisticStoppedSec(view.myAttempt.elapsedSec);
    }
  }, [view?.myAttempt]);

  const effectiveRunning =
    view?.phase === "ATTEMPT" &&
    (optimisticState === "running" || (optimisticState === "idle" && Boolean(view.isMyClockRunning)));

  // Smooth 60fps clock tick while running
  useEffect(() => {
    if (!view) return;
    if (view.phase === "FREE_FORM") {
      if (!view.freeFormRunning || !view.freeFormStartedAt) {
        setLiveSec((view.freeFormAccumulatedMs ?? 0) / 1000);
        return;
      }
      let raf = 0;
      const tick = () => {
        const base = view.freeFormAccumulatedMs ?? 0;
        const elapsed = base + Math.max(0, Date.now() - view.freeFormStartedAt!);
        setLiveSec(elapsed / 1000);
        raf = window.requestAnimationFrame(tick);
      };
      raf = window.requestAnimationFrame(tick);
      return () => window.cancelAnimationFrame(raf);
    }

    if (!effectiveRunning) {
      return;
    }

    if (clientStartPerfRef.current === null) {
      clientStartPerfRef.current = performance.now();
    }
    let raf = 0;
    const tick = () => {
      const start = clientStartPerfRef.current ?? performance.now();
      setLiveSec(Math.max(0, (performance.now() - start) / 1000));
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [view, effectiveRunning]);

  const handleStartClock = useCallback(() => {
    if (actionLockRef.current || effectiveRunning || optimisticState === "stopped" || view?.myAttempt) return;
    actionLockRef.current = true;
    setErrorMsg(null);
    const nowPerf = performance.now();
    clientStartPerfRef.current = nowPerf;
    setLiveSec(0);
    setOptimisticState("running");
    playSimpleClick();
    void sendAction("start_clock").then((res) => {
      actionLockRef.current = false;
      if (!res.ok) {
        clientStartPerfRef.current = null;
        setOptimisticState("idle");
        setLiveSec(0);
        setErrorMsg(res.error ?? "Could not start clock.");
      }
    });
  }, [effectiveRunning, optimisticState, playSimpleClick, sendAction, view?.myAttempt]);

  const handleStopClock = useCallback(() => {
    if (!effectiveRunning) return;
    const start = clientStartPerfRef.current;
    const offsetMs = view?.mode === "guess_the_time" ? 0 : 1000;
    const elapsedMs =
      start !== null ? Math.max(10, Math.round(performance.now() - start) + offsetMs) : undefined;
    const frozenSec = elapsedMs !== undefined ? elapsedMs / 1000 : liveSec + offsetMs / 1000;
    setErrorMsg(null);
    setOptimisticState("stopped");
    setOptimisticStoppedSec(frozenSec);
    setLiveSec(frozenSec);
    playSimpleClick();
    void sendAction("stop_clock", { elapsedMs }).then((res) => {
      if (!res.ok) {
        setErrorMsg(res.error ?? "Could not stop clock.");
      }
    });
  }, [effectiveRunning, liveSec, playSimpleClick, sendAction, view?.mode]);

  const handleFreeToggle = useCallback(() => {
    if (submitting) return;
    setErrorMsg(null);
    playSimpleClick();
    setSubmitting(true);
    void sendAction("free_toggle").then((res) => {
      setSubmitting(false);
      if (!res.ok) {
        setErrorMsg(res.error ?? "Could not toggle stopwatch.");
      }
    });
  }, [playSimpleClick, sendAction, submitting]);

  const handleSubmitGuess = async (e: FormEvent) => {
    e.preventDefault();
    const val = Number(guessInput);
    if (!Number.isFinite(val) || val < 0) {
      setErrorMsg("Enter a valid time in seconds (e.g. 5.25).");
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    const res = await sendAction("submit_guess", { guessSec: val });
    setSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error ?? "Could not submit guess.");
    } else {
      setGuessInput("");
    }
  };

  // Spacebar / Enter shortcut for Start/Stop
  useEffect(() => {
    if (!view) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== "Space" && e.code !== "Enter") return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (howToOpen) return;

      if (view.phase === "FREE_FORM") {
        e.preventDefault();
        handleFreeToggle();
        return;
      }
      if (view.phase === "ATTEMPT") {
        const myTurn = !view.isTurnBased || view.activePlayerId === room.selfId;
        if (!myTurn) return;
        if (effectiveRunning) {
          e.preventDefault();
          handleStopClock();
        } else if (!view.myAttempt && optimisticState !== "stopped") {
          e.preventDefault();
          handleStartClock();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, room.selfId, howToOpen, effectiveRunning, optimisticState, handleFreeToggle, handleStartClock, handleStopClock]);

  const standingsRows = useMemo(() => {
    if (!view) return [];
    const attemptByPlayer = new Map<string, AttemptRecord>();
    if (view.reveal?.attempts) {
      for (const a of view.reveal.attempts) attemptByPlayer.set(a.playerId, a);
    }
    if (view.myAttempt) {
      attemptByPlayer.set(room.selfId, view.myAttempt);
    }

    return room.players.map((p) => {
      const attempt = attemptByPlayer.get(p.id);
      const isRunning = view.runningIds.includes(p.id);
      const hasSubmitted = view.submittedIds.includes(p.id);
      const isActiveTurn = view.isTurnBased && view.activePlayerId === p.id;
      return {
        id: p.id,
        nickname: p.nickname,
        isSelf: p.id === room.selfId,
        isRunning,
        hasSubmitted,
        isActiveTurn,
        attempt,
        score: view.scores[p.id] ?? 0,
      };
    });
  }, [view, room.players, room.selfId]);

  if (!view) {
    return (
      <div className="ctp-container py-12 text-center text-sm text-[var(--muted)]">
        Loading Stopwatch…
      </div>
    );
  }

  if (view.passThePhone) {
    return (
      <PassThePhoneStopwatch
        view={view}
        playClick={playSimpleClick}
        onLeave={() => {
          void leaveRoom();
          navigate("/");
        }}
        onOpenHowTo={() => setHowToOpen(true)}
        howToOpen={howToOpen}
        onCloseHowTo={() => setHowToOpen(false)}
        gameMeta={gameMeta}
      />
    );
  }

  const targetDisplay =
    view.phase === "FREE_FORM"
      ? "FREE RUN"
      : view.mode === "dont_go_over"
        ? formatLedTime(view.dontGoOverLimitSec)
        : view.mode === "guess_the_time" && view.phase !== "REVEAL"
          ? "??:??.??"
          : view.mode === "timer_imposter" && view.isImposter && view.phase !== "REVEAL"
            ? "IMPOSTER"
            : formatLedTime(view.targetSec);

  const showLiveCount = view.showLiveCount !== false;

  const isBlindTick =
    (view.phase === "FREE_FORM" && view.freeFormHidden && view.freeFormRunning) ||
    (view.phase === "ATTEMPT" &&
      effectiveRunning &&
      (!showLiveCount || view.mode === "guess_the_time"));

  const yourTimeValue =
    view.phase === "FREE_FORM"
      ? isBlindTick
        ? null
        : liveSec
      : view.myAttempt
        ? view.myAttempt.elapsedSec
        : optimisticStoppedSec !== null
          ? optimisticStoppedSec
          : effectiveRunning
            ? isBlindTick
              ? null
              : liveSec
            : view.mode === "guess_the_time" && view.phase === "REVEAL" && view.runnerElapsedSec !== null
              ? view.runnerElapsedSec
              : 0;

  const activeAttempt =
    view.myAttempt ??
    view.reveal?.attempts.find((a) => a.playerId === room.selfId) ??
    null;

  const deltaInfo = activeAttempt ? formatDeltaBadge(activeAttempt.deltaSec) : null;
  const myTurn = !view.isTurnBased || view.activePlayerId === room.selfId;
  const activePlayerName =
    room.players.find((p) => p.id === view.activePlayerId)?.nickname ?? "Player";

  return (
    <div className="ctp-container py-6 max-w-3xl mx-auto space-y-6">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider border border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-300">
            {view.modeLabel}
          </span>
          {view.phase !== "FREE_FORM" && (
            <span className="text-xs font-mono font-bold text-[var(--muted)]">
              Round {view.round} / {view.totalRounds}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setHowToOpen(true)}
            className="ctp-btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1.5"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Help</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void leaveRoom();
              navigate("/");
            }}
            className="ctp-btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1.5 text-rose-500"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Leave</span>
          </button>
        </div>
      </div>

      {view.mode === "timer_imposter" && view.phase !== "REVEAL" && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-center text-xs sm:text-sm font-bold ${
            view.isImposter
              ? "border-rose-500/50 bg-rose-500/15 text-rose-400"
              : "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
          }`}
        >
          {view.isImposter
            ? "YOU ARE THE IMPOSTER — You don't know the target! Stop the blind clock and blend in."
            : `Crewmate — Stop the blind clock near ${formatLedTime(view.targetSec)} and spot who fakes it!`}
        </div>
      )}

      {/* Optional Radial Tick Dial OR Classic Dual LED Displays */}
      {view.radialDial ? (
        <RadialTickDial
          targetDisplay={targetDisplay}
          yourTimeDisplay={
            view.phase === "ATTEMPT" &&
            effectiveRunning &&
            showLiveCount &&
            view.mode !== "guess_the_time"
              ? formatLedTime(liveSec + 1)
              : formatLedTime(yourTimeValue)
          }
          isRunning={effectiveRunning}
          isBlind={isBlindTick}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5 text-center">
          <div className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-rose-500">
            {view.mode === "dont_go_over" ? "Limit" : "Target"}
          </div>
          <div className="rounded-2xl bg-[#07090d] border-2 border-zinc-800 px-5 py-4 shadow-inner">
            <span className="font-mono text-3xl sm:text-4xl font-black tracking-wider text-rose-500 tabular-nums">
              {targetDisplay}
            </span>
          </div>
        </div>

        <div className="space-y-1.5 text-center">
          <div className="flex items-center justify-center gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-[0.18em] text-emerald-500">
              {view.mode === "guess_the_time" && view.phase === "REVEAL" ? "Actual Time" : "Your Time"}
            </span>
            {view.phase === "ATTEMPT" && view.mode !== "guess_the_time" && (
              isHost ? (
                <button
                  type="button"
                  onClick={() => void sendAction("toggle_live_count")}
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted)] hover:text-[var(--text)]"
                  title={showLiveCount ? "Hide live count for all players" : "Show live count for all players"}
                >
                  {showLiveCount ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span>{showLiveCount ? "Visible" : "Hidden"}</span>
                </button>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted)]">
                  {showLiveCount ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span>{showLiveCount ? "Visible" : "Hidden"}</span>
                </span>
              )
            )}
          </div>
          <div className="rounded-2xl bg-[#07090d] border-2 border-zinc-800 px-5 py-4 shadow-inner">
            <span className="font-mono text-3xl sm:text-4xl font-black tracking-wider text-lime-400 tabular-nums">
              {view.phase === "ATTEMPT" &&
              effectiveRunning &&
              showLiveCount &&
              view.mode !== "guess_the_time"
                ? formatLedTime(liveSec + 1)
                : formatLedTime(yourTimeValue)}
            </span>
          </div>
        </div>
      </div>
      )}

      {/* Difference Pill */}
      {deltaInfo && (
        <div className="flex flex-col items-center gap-1">
          <span className="text-[10px] font-extrabold uppercase tracking-[0.2em] text-[var(--muted)]">
            Difference
          </span>
          <div className="inline-flex items-center gap-2.5 rounded-full border border-[var(--border)] bg-[var(--card-bg)] px-5 py-2 shadow-sm">
            <span className="font-mono text-xl font-black tabular-nums text-[var(--text)]">
              {deltaInfo.value}
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold uppercase tracking-wider text-white ${
                deltaInfo.tone === "exact"
                  ? "bg-emerald-500"
                  : deltaInfo.tone === "over"
                    ? "bg-orange-500"
                    : "bg-sky-500"
              }`}
            >
              {deltaInfo.tag}
            </span>
          </div>
        </div>
      )}

      {/* Center Tactile Arcade Button */}
      <div className="flex flex-col items-center justify-center py-3 gap-4">
        {view.phase === "FREE_FORM" ? (
          <>
            <button
              type="button"
              disabled={submitting}
              onPointerDown={(e) => {
                e.preventDefault();
                handleFreeToggle();
              }}
              className={`w-44 h-44 rounded-full font-extrabold text-2xl tracking-wide text-white shadow-[0_12px_0_rgba(0,0,0,0.45),0_20px_35px_rgba(0,0,0,0.35)] touch-none select-none flex flex-col items-center justify-center border-4 ${
                view.freeFormRunning
                  ? "bg-gradient-to-b from-rose-400 to-rose-600 border-rose-300/60"
                  : "bg-gradient-to-b from-emerald-400 to-emerald-600 border-emerald-300/60"
              }`}
            >
              <span>{view.freeFormRunning ? "STOP" : "START"}</span>
              <span className="text-[11px] font-semibold opacity-85 mt-1">Space / Touch</span>
            </button>

            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void sendAction("free_toggle_hide")}
                className="ctp-btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1.5"
              >
                {view.freeFormHidden ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{view.freeFormHidden ? "Show" : "Hide"}</span>
              </button>
              {isHost && (
                <>
                  <button
                    type="button"
                    onClick={() => void sendAction("free_reset")}
                    className="ctp-btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1.5"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void sendAction("free_end")}
                    className="ctp-btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1.5 text-rose-500"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>End</span>
                  </button>
                </>
              )}
            </div>
          </>
        ) : view.phase === "GUESS_INPUT" ? (
          view.myGuess !== null ? (
            <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-5 py-3 text-sm font-bold text-emerald-600 dark:text-emerald-300">
              Guess locked: {view.myGuess.toFixed(2)}s — waiting for others…
            </div>
          ) : (
            <form onSubmit={handleSubmitGuess} className="flex items-center gap-2 w-full max-w-xs">
              <input
                type="number"
                step="0.01"
                min="0"
                value={guessInput}
                onChange={(e) => setGuessInput(e.target.value)}
                placeholder="Guess seconds (e.g. 5.40)"
                className="ctp-input flex-1 text-sm font-mono"
                autoFocus
              />
              <button
                type="submit"
                disabled={submitting}
                className="ctp-btn-primary !px-4 !py-2.5 text-sm inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Lock</span>
              </button>
            </form>
          )
        ) : view.phase === "IMPOSTER_VOTE" ? (
          <div className="w-full max-w-md space-y-3 text-center">
            <div className="text-sm font-bold text-[var(--text)]">
              Everyone finished! Who was the Timer Imposter?
            </div>
            <div className="grid grid-cols-2 gap-2">
              {room.players.map((p) => {
                const myVote = view.imposterVotes?.[room.selfId];
                const voted = myVote === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => void sendAction("vote_imposter", { targetId: p.id })}
                    className={`rounded-xl border px-3 py-2.5 text-sm font-semibold transition cursor-pointer ${
                      voted
                        ? "border-rose-500 bg-rose-500/20 text-rose-400"
                        : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-rose-500/50"
                    }`}
                  >
                    {p.nickname} {voted ? "✓" : ""}
                  </button>
                );
              })}
            </div>
            <div className="text-xs text-[var(--muted)]">
              Votes: {Object.keys(view.imposterVotes ?? {}).length} / {room.players.length}
            </div>
          </div>
        ) : view.phase === "REVEAL" ? (
          <div className="text-center space-y-3">
            <div className="text-sm font-bold text-[var(--text)]">
              {view.reveal?.title}
              {view.reveal?.subtitle ? (
                <span className="block text-xs font-normal text-[var(--muted)] mt-0.5">
                  {view.reveal.subtitle}
                </span>
              ) : null}
            </div>
            {isHost ? (
              <button
                type="button"
                onClick={() => void sendAction("next_round")}
                className="w-40 h-40 rounded-full font-extrabold text-lg text-white bg-gradient-to-b from-violet-400 to-violet-600 border-4 border-violet-300/60 shadow-[0_10px_0_rgba(0,0,0,0.45),0_18px_30px_rgba(124,58,237,0.35)] active:translate-y-1.5 transition-transform flex items-center justify-center mx-auto"
              >
                {view.round >= view.totalRounds ? "Finish" : "Next Round"}
              </button>
            ) : (
              <div className="text-xs font-semibold text-[var(--muted)]">
                Waiting for host to start next round…
              </div>
            )}
          </div>
        ) : !myTurn ? (
          <div className="w-44 h-44 rounded-full bg-zinc-700/80 border-4 border-zinc-500/40 text-white/85 font-bold text-sm px-4 text-center flex flex-col items-center justify-center shadow-inner">
            <span className="text-[11px] uppercase tracking-wider opacity-75">Turn</span>
            <span className="text-lg font-extrabold mt-0.5 truncate max-w-full">{activePlayerName}</span>
          </div>
        ) : effectiveRunning ? (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              handleStopClock();
            }}
            className="w-44 h-44 rounded-full font-extrabold text-2xl tracking-wide text-white bg-gradient-to-b from-rose-400 to-rose-600 border-4 border-rose-300/60 shadow-[0_12px_0_rgba(0,0,0,0.45),0_20px_35px_rgba(244,63,94,0.35)] touch-none select-none flex flex-col items-center justify-center"
          >
            <span>STOP</span>
            <span className="text-[11px] font-semibold opacity-85 mt-1">Space / Touch</span>
          </button>
        ) : view.myAttempt || optimisticStoppedSec !== null ? (
          <div className="w-44 h-44 rounded-full bg-slate-700 border-4 border-slate-500/50 text-white font-bold text-sm px-4 text-center flex flex-col items-center justify-center shadow-lg">
            <span className="text-[11px] uppercase tracking-wider opacity-75">Locked</span>
            <span className="font-mono text-xl font-black mt-1">
              {(view.myAttempt?.elapsedSec ?? optimisticStoppedSec ?? 0).toFixed(2)}s
            </span>
            <span className="text-[11px] opacity-75 mt-1">Waiting for others…</span>
          </div>
        ) : (
          <button
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              handleStartClock();
            }}
            className="w-44 h-44 rounded-full font-extrabold text-2xl tracking-wide text-white bg-gradient-to-b from-emerald-400 to-emerald-600 border-4 border-emerald-300/60 shadow-[0_12px_0_rgba(0,0,0,0.45),0_20px_35px_rgba(16,185,129,0.35)] touch-none select-none flex flex-col items-center justify-center"
          >
            <span>START</span>
            <span className="text-[11px] font-semibold opacity-85 mt-1">Space / Touch</span>
          </button>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-500 font-semibold">
            {errorMsg}
          </div>
        )}
      </div>

      {/* Clean Standings Table (Reference Layout) */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] overflow-hidden shadow-sm">
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="text-sm font-extrabold">Standings</h3>
          <span className="text-[11px] text-[var(--muted)] font-mono">
            {room.players.length} player{room.players.length === 1 ? "" : "s"}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
                <th className="px-4 py-2.5">Player</th>
                <th className="px-4 py-2.5 text-right">Time</th>
                <th className="px-4 py-2.5 text-right">Delta</th>
                <th className="px-4 py-2.5 text-right">Pts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {standingsRows.map((row) => {
                const timeCell = row.attempt
                  ? `${row.attempt.elapsedSec.toFixed(2)}s`
                  : row.isRunning
                    ? "Running…"
                    : row.hasSubmitted
                      ? "Locked"
                      : "--";
                const deltaCell = row.attempt
                  ? `${row.attempt.deltaSec >= 0 ? "+" : ""}${row.attempt.deltaSec.toFixed(2)}`
                  : "--";
                return (
                  <tr
                    key={row.id}
                    className={row.isSelf ? "bg-emerald-500/[0.08]" : ""}
                  >
                    <td className="px-4 py-2.5 font-semibold">
                      <span className="inline-flex items-center gap-2">
                        <span>{row.nickname}</span>
                        {row.isSelf && (
                          <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                            (You)
                          </span>
                        )}
                        {row.isActiveTurn && (
                          <span className="text-[10px] font-bold uppercase text-violet-500">
                            ● Turn
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {timeCell}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-[var(--muted)]">
                      {deltaCell}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-extrabold">
                      {row.score}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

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

function RadialTickDial({
  targetDisplay,
  yourTimeDisplay,
  isRunning,
  isBlind,
}: {
  targetDisplay: string;
  yourTimeDisplay: string;
  isRunning: boolean;
  isBlind: boolean;
}) {
  const ticks = Array.from({ length: 60 });
  return (
    <div
      data-testid="stopwatch-radial-dial"
      className="flex flex-col items-center gap-3 py-2"
    >
      <div className="px-4 py-1 rounded-full bg-[#07090d] border border-zinc-800 text-xs font-mono font-bold text-rose-400">
        Target: {targetDisplay}
      </div>
      <div className="relative w-52 h-52 flex items-center justify-center">
        <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90">
          <circle
            cx="100"
            cy="100"
            r="84"
            fill="#07090d"
            stroke={isRunning ? "#f97316" : "#27272a"}
            strokeWidth="6"
          />
          {ticks.map((_, i) => {
            const angle = (i / 60) * 2 * Math.PI;
            const r1 = i % 5 === 0 ? 68 : 73;
            const r2 = 79;
            return (
              <line
                key={i}
                x1={100 + r1 * Math.cos(angle)}
                y1={100 + r1 * Math.sin(angle)}
                x2={100 + r2 * Math.cos(angle)}
                y2={100 + r2 * Math.sin(angle)}
                stroke={i % 5 === 0 ? "#a1a1aa" : "#52525b"}
                strokeWidth={i % 5 === 0 ? "2" : "1"}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-3xl font-black tracking-wider text-lime-400 tabular-nums">
            {isBlind ? "•••" : yourTimeDisplay}
          </span>
          <span className="text-[10px] uppercase tracking-widest text-zinc-400 mt-1">
            {isBlind ? "Hidden" : isRunning ? "Running" : "Stopped"}
          </span>
        </div>
      </div>
    </div>
  );
}

function PassThePhoneStopwatch({
  view,
  playClick,
  onLeave,
  onOpenHowTo,
  howToOpen,
  onCloseHowTo,
  gameMeta,
}: {
  view: StopwatchView;
  playClick: () => void;
  onLeave: () => void;
  onOpenHowTo: () => void;
  howToOpen: boolean;
  onCloseHowTo: () => void;
  gameMeta?: (typeof PLANNED_GAME_CATALOG)[number];
}) {
  const [names, setNames] = useState<string[]>(["Player 1", "Player 2", "Player 3"]);
  const [stage, setStage] = useState<"setup" | "peek" | "turn" | "done_turn" | "reveal">("setup");
  const [turnIdx, setTurnIdx] = useState(0);
  const [targetSec, setTargetSec] = useState(6.0);
  const [imposterIdx, setImposterIdx] = useState(0);
  const [peekOpen, setPeekOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [liveSec, setLiveSec] = useState(0);
  const [results, setResults] = useState<{ name: string; elapsed: number }[]>([]);
  const startPerfRef = useRef<number | null>(null);

  const isImposterMode = view.mode === "timer_imposter";
  const cleanNames = names.map((n, i) => n.trim() || `Player ${i + 1}`);

  useEffect(() => {
    if (!running || !startPerfRef.current) return;
    let raf = 0;
    const tick = () => {
      if (startPerfRef.current) {
        setLiveSec((performance.now() - startPerfRef.current) / 1000);
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  const startNewRound = () => {
    const nextTarget = Math.round((3 + Math.random() * 6) * 100) / 100;
    setTargetSec(nextTarget);
    setImposterIdx(Math.floor(Math.random() * cleanNames.length));
    setTurnIdx(0);
    setResults([]);
    setPeekOpen(false);
    setRunning(false);
    setLiveSec(0);
    setStage(isImposterMode ? "peek" : "turn");
  };

  const handleToggleClock = () => {
    playClick();
    if (!running) {
      startPerfRef.current = performance.now();
      setLiveSec(0);
      setRunning(true);
    } else {
      const elapsed = startPerfRef.current
        ? Math.round(((performance.now() - startPerfRef.current) / 1000) * 100) / 100
        : 0;
      startPerfRef.current = null;
      setRunning(false);
      setLiveSec(elapsed);
      setResults((prev) => [...prev, { name: cleanNames[turnIdx], elapsed }]);
      setStage("done_turn");
    }
  };

  return (
    <div className="ctp-container py-6 max-w-3xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="px-3 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider border border-violet-500/40 bg-violet-500/15 text-violet-700 dark:text-violet-300">
            {view.modeLabel} · Pass the Phone
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenHowTo}
            className="ctp-btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1.5"
          >
            <HelpCircle className="w-3.5 h-3.5" />
            <span>Help</span>
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="ctp-btn-secondary !py-1.5 !px-3 text-xs inline-flex items-center gap-1.5 text-rose-500"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Leave</span>
          </button>
        </div>
      </div>

      {stage === "setup" && (
        <div className="ctp-card p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Local Players ({names.length}/8)</h2>
            {names.length < 8 && (
              <button
                type="button"
                onClick={() => setNames((p) => [...p, `Player ${p.length + 1}`])}
                className="ctp-btn-secondary !py-1.5 !px-3 text-xs"
              >
                + Add Player
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {names.map((name, i) => (
              <div key={i} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={name}
                  maxLength={18}
                  onChange={(e) => {
                    const next = [...names];
                    next[i] = e.target.value;
                    setNames(next);
                  }}
                  className="ctp-input !py-2 text-sm"
                />
                {names.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setNames((p) => p.filter((_, idx) => idx !== i))}
                    className="px-2.5 py-2 rounded-lg border border-[var(--border)] text-xs text-rose-500"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
          <button type="button" onClick={startNewRound} className="ctp-btn-primary w-full">
            Start Round
          </button>
        </div>
      )}

      {stage === "peek" && (
        <div className="ctp-card p-6 text-center space-y-4">
          <div className="text-xs font-mono uppercase tracking-wider text-[var(--muted)]">
            Pass to {cleanNames[turnIdx]}
          </div>
          <button
            type="button"
            onClick={() => setPeekOpen((v) => !v)}
            className="w-full rounded-2xl border-2 border-indigo-500/40 bg-indigo-500/10 p-8 space-y-2 cursor-pointer"
          >
            {!peekOpen ? (
              <>
                <div className="text-lg font-bold">Tap to Peek Your Target</div>
                <div className="text-xs text-[var(--muted)]">Keep screen hidden from others.</div>
              </>
            ) : turnIdx === imposterIdx ? (
              <>
                <div className="text-2xl font-black text-rose-500">YOU ARE THE IMPOSTER</div>
                <div className="text-xs text-[var(--muted)]">You don't know the target—fake it!</div>
              </>
            ) : (
              <>
                <div className="text-xs font-bold uppercase text-emerald-500">Target Time</div>
                <div className="text-3xl font-black font-mono">{formatLedTime(targetSec)}</div>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setPeekOpen(false);
              if (turnIdx + 1 < cleanNames.length) {
                setTurnIdx((t) => t + 1);
              } else {
                setTurnIdx(0);
                setStage("turn");
              }
            }}
            className="ctp-btn-primary w-full"
          >
            {turnIdx + 1 < cleanNames.length
              ? `Hide & Pass to ${cleanNames[turnIdx + 1]}`
              : "Start Blind Turns"}
          </button>
        </div>
      )}

      {(stage === "turn" || stage === "done_turn") && (
        <div className="space-y-5 text-center">
          <div className="text-sm font-bold">{cleanNames[turnIdx]}'s Turn</div>
          {view.radialDial ? (
            <RadialTickDial
              targetDisplay={isImposterMode ? "HIDDEN" : formatLedTime(targetSec)}
              yourTimeDisplay={formatLedTime(liveSec)}
              isRunning={running}
              isBlind={true}
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="rounded-2xl bg-[#07090d] border-2 border-zinc-800 px-5 py-4">
                <div className="text-[10px] uppercase text-rose-500 font-bold mb-1">Target</div>
                <span className="font-mono text-3xl font-black text-rose-500">
                  {isImposterMode ? "??:??.??" : formatLedTime(targetSec)}
                </span>
              </div>
              <div className="rounded-2xl bg-[#07090d] border-2 border-zinc-800 px-5 py-4">
                <div className="text-[10px] uppercase text-emerald-500 font-bold mb-1">Your Time</div>
                <span className="font-mono text-3xl font-black text-lime-400">
                  {stage === "done_turn" ? "HIDDEN" : formatLedTime(null)}
                </span>
              </div>
            </div>
          )}

          {stage === "turn" ? (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                handleToggleClock();
              }}
              className={`w-44 h-44 rounded-full font-extrabold text-2xl text-white border-4 mx-auto flex items-center justify-center ${
                running
                  ? "bg-gradient-to-b from-rose-400 to-rose-600 border-rose-300/60"
                  : "bg-gradient-to-b from-emerald-400 to-emerald-600 border-emerald-300/60"
              }`}
            >
              {running ? "STOP" : "START"}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setLiveSec(0);
                if (turnIdx + 1 < cleanNames.length) {
                  setTurnIdx((t) => t + 1);
                  setStage("turn");
                } else {
                  setStage("reveal");
                }
              }}
              className="ctp-btn-primary w-full max-w-sm mx-auto"
            >
              {turnIdx + 1 < cleanNames.length
                ? `Hide score & pass to ${cleanNames[turnIdx + 1]}`
                : "Reveal Round Results"}
            </button>
          )}
        </div>
      )}

      {stage === "reveal" && (
        <div className="ctp-card p-6 space-y-4">
          <div className="text-center space-y-1">
            <div className="text-xs font-mono uppercase text-[var(--muted)]">
              Target was {formatLedTime(targetSec)}
            </div>
            {isImposterMode && (
              <div className="text-lg font-bold text-rose-500">
                Imposter: {cleanNames[imposterIdx]}
              </div>
            )}
          </div>
          <div className="divide-y divide-[var(--border)]">
            {[...results]
              .sort((a, b) => Math.abs(a.elapsed - targetSec) - Math.abs(b.elapsed - targetSec))
              .map((r, i) => {
                const delta = r.elapsed - targetSec;
                return (
                  <div key={i} className="py-2.5 flex items-center justify-between text-sm">
                    <span className="font-semibold">{r.name}</span>
                    <span className="font-mono">
                      {r.elapsed.toFixed(2)}s ({delta >= 0 ? `+${delta.toFixed(2)}` : delta.toFixed(2)}s)
                    </span>
                  </div>
                );
              })}
          </div>
          <div className="flex gap-3">
            <button type="button" onClick={startNewRound} className="ctp-btn-primary flex-1">
              Next Round
            </button>
            <button type="button" onClick={() => setStage("setup")} className="ctp-btn-secondary flex-1">
              Edit Players
            </button>
          </div>
        </div>
      )}

      {gameMeta && (
        <HowToPlayModal
          open={howToOpen}
          onClose={onCloseHowTo}
          gameName={gameMeta.name}
          info={gameMeta.howToPlay}
        />
      )}
    </div>
  );
}
