import { Trophy } from "lucide-react";
import type { GameResultsProps } from "../../registry/GameRegistry";

interface AttemptRecord {
  playerId: string;
  nickname: string;
  elapsedSec: number;
  targetSec: number;
  deltaSec: number;
  absErrorSec: number;
  pointsAwarded: number;
  timedOut?: boolean;
}

interface RoundLogEntry {
  round: number;
  title: string;
  subtitle: string;
  attempts: AttemptRecord[];
}

interface StopwatchResultDetails {
  mode: string;
  modeLabel: string;
  rounds: RoundLogEntry[];
}

export default function StopwatchResults({ room, result }: GameResultsProps) {
  const details = result.details as StopwatchResultDetails | undefined;
  const roundLogs = details?.rounds ?? [];
  const winners = result.rankings.filter((r) => r.isWinner);
  const topWinners = winners.length > 0 ? winners : result.rankings.slice(0, 1);

  return (
    <div className="space-y-5">
      {/* Winner Card matching new Stopwatch style */}
      <div className="rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-500/15 via-[var(--card-bg)] to-violet-500/10 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 shrink-0">
            <Trophy className="w-6 h-6" />
          </div>
          <div>
            <div className="text-[11px] font-extrabold uppercase tracking-widest text-amber-500">
              {details?.modeLabel ?? "Stopwatch"} · Match Complete
            </div>
            <h2 className="text-xl font-extrabold text-[var(--text)] mt-0.5">
              {topWinners.map((w) => w.nickname).join(" & ")} {topWinners.length > 1 ? "Tie!" : "Wins!"}
            </h2>
            {result.summaryNote && (
              <p className="text-xs text-[var(--muted)] mt-0.5">{result.summaryNote}</p>
            )}
          </div>
        </div>
        {topWinners[0] && (
          <div className="rounded-xl bg-[#07090d] border border-zinc-800 px-4 py-2 text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
              Top Score
            </div>
            <div className="font-mono text-2xl font-black text-lime-400">
              {topWinners[0].score}
            </div>
          </div>
        )}
      </div>

      {/* Final Standings Table */}
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border)] flex items-center justify-between">
          <h3 className="text-sm font-extrabold">Final Standings</h3>
          <span className="text-xs font-mono text-[var(--muted)]">
            {result.rankings.length} player{result.rankings.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
                <th className="px-4 py-2.5">#</th>
                <th className="px-4 py-2.5">Player</th>
                <th className="px-4 py-2.5">Stats</th>
                <th className="px-4 py-2.5 text-right">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {result.rankings.map((entry) => {
                const isSelf = entry.playerId === room.selfId;
                return (
                  <tr key={entry.playerId} className={isSelf ? "bg-emerald-500/[0.08]" : ""}>
                    <td className="px-4 py-2.5 font-mono font-bold text-[var(--muted)]">
                      #{entry.rank}
                    </td>
                    <td className="px-4 py-2.5 font-semibold">
                      <span className="inline-flex items-center gap-2">
                        <span>{entry.nickname}</span>
                        {isSelf && (
                          <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                            (You)
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-xs font-mono text-[var(--muted)]">
                      {entry.stats ?? "—"}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                      {entry.score}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Compact Round Breakdown */}
      {roundLogs.length > 0 && (
        <details className="rounded-2xl border border-[var(--border)] bg-[var(--card-bg)] p-4">
          <summary className="cursor-pointer text-xs font-extrabold uppercase tracking-wider text-[var(--muted)] flex items-center justify-between">
            <span>Round Breakdown ({roundLogs.length})</span>
            <span className="font-normal normal-case">Click to expand</span>
          </summary>
          <div className="mt-3 space-y-3">
            {roundLogs.map((r) => (
              <div key={r.round} className="rounded-xl border border-[var(--border)] bg-[var(--bg)] overflow-hidden">
                <div className="px-3 py-2 border-b border-[var(--border)] text-xs font-bold flex items-center justify-between">
                  <span>Round {r.round} · {r.title}</span>
                  <span className="text-[11px] font-normal text-[var(--muted)]">{r.subtitle}</span>
                </div>
                <table className="w-full text-left text-xs">
                  <tbody className="divide-y divide-[var(--border)]">
                    {r.attempts.map((a) => (
                      <tr key={a.playerId}>
                        <td className="px-3 py-1.5 font-semibold">{a.nickname}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-emerald-600 dark:text-emerald-400">
                          {a.timedOut ? "Timed out" : `${a.elapsedSec.toFixed(2)}s`}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-[var(--muted)]">
                          {a.timedOut ? "--" : `${a.deltaSec >= 0 ? "+" : ""}${a.deltaSec.toFixed(2)}`}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono font-bold">
                          +{a.pointsAwarded}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
