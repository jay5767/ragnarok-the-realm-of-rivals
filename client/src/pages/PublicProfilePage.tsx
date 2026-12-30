import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Award, Crown, Flame, Gamepad2, Gem, History, Lock, Sparkles, Trophy } from "lucide-react";
import { useAuth } from "../auth/AuthContext";
import { PixelAvatarBadge } from "../auth/PixelAvatarBadge";
import { GAME_HELP_ENTRIES } from "../data/gameHelp";

interface PublicProfileResponse {
  ok: boolean;
  user: {
    id: string;
    playerId: string;
    displayName: string;
    avatarKey: string;
    createdAt: string;
    lastSeenAt: string;
  };
  totals: {
    gamesPlayed: number;
    wins: number;
    losses: number;
    winRate: number;
    totalScore: number;
    globalRank: number | null;
  };
  gameStats: Array<{
    gameType: string;
    gamesPlayed: number;
    wins: number;
    losses: number;
    winRate: number;
    totalScore: number;
    bestScore: number;
  }>;
  recentMatches: Array<{
    id: string;
    gameType: string;
    endedAt: string;
    score: number;
    placement: number;
    result: string;
    playerCount: number;
  }>;
  topAchievements?: Array<{
    id: string;
    title: string;
    description: string;
    category: string;
    accent: string;
    xp: number;
    unlockedAt: string | null;
  }>;
  achievementSummary?: {
    level: number;
    unlockedCount: number;
    totalCount: number;
  };
  privacy?: {
    achievementsHidden: boolean;
    matchHistoryHidden: boolean;
    leaderboardHidden: boolean;
  };
}

export function PublicProfilePage() {
  const { userId } = useParams<{ userId: string }>();
  const { apiFetch } = useAuth();
  const [profile, setProfile] = useState<PublicProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    setLoading(true);
    setError(null);
    apiFetch(`/api/players/${encodeURIComponent(userId)}/profile`)
      .then(async (r) => {
        const json = (await r.json()) as PublicProfileResponse & { error?: string };
        if (!active) return;
        if (!r.ok || !json.ok) setError(json.error ?? "Player not found.");
        else setProfile(json);
      })
      .catch(() => {
        if (active) setError("Unable to load player profile.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [apiFetch, userId]);

  if (loading) {
    return (
      <div className="ctp-container py-12 max-w-4xl">
        <div className="ctp-card p-8 text-center text-sm text-[var(--muted)] animate-pulse">
          Loading player profile...
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="ctp-container py-12 max-w-lg text-center space-y-4">
        <div className="ctp-card p-8 space-y-3">
          <h1 className="text-xl font-bold">{error || "Player not found"}</h1>
          <Link to="/leaderboard" className="btn fx-50 !rounded-xl !px-5 inline-flex">
            <span className="btn-label">Back to Leaderboard</span>
          </Link>
        </div>
      </div>
    );
  }

  const { user, totals, gameStats, recentMatches, topAchievements = [], achievementSummary, privacy } = profile;

  return (
    <div className="ctp-container py-8 max-w-5xl space-y-6">
      <Link
        to="/leaderboard"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--muted)] hover:text-[var(--text)] transition-colors"
      >
        <ArrowLeft className="w-4 h-4" /> Back to Leaderboard
      </Link>

      {/* Player Header */}
      <div className="beam">
        <div className="beam-inner bg-white dark:bg-[#0e0a1b]/95 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <PixelAvatarBadge avatarKey={user.avatarKey} size={64} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="fx-ember text-2xl sm:text-3xl font-extrabold break-words">
                  {user.displayName}
                </h1>
                {totals.globalRank && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/40 px-2.5 py-0.5 text-xs font-extrabold text-amber-600 dark:text-amber-300">
                    <Flame className="w-3.5 h-3.5" /> Global #{totals.globalRank}
                  </span>
                )}
              </div>
              <div className="text-xs font-mono text-[var(--muted)] mt-1">
                Player ID: {user.playerId || "—"} · Joined {new Date(user.createdAt).toLocaleDateString()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 shrink-0">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-center">
              <div className="text-[10px] uppercase text-[var(--muted)]">Wins</div>
              <div className="text-base font-extrabold font-mono-tabular">{totals.wins}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-center">
              <div className="text-[10px] uppercase text-[var(--muted)]">Played</div>
              <div className="text-base font-extrabold font-mono-tabular">{totals.gamesPlayed}</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 text-center">
              <div className="text-[10px] uppercase text-[var(--muted)]">Win Rate</div>
              <div className="text-base font-extrabold font-mono-tabular text-emerald-600 dark:text-emerald-400">
                {totals.winRate}%
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Top 5 Achievements (Golden Prestige Showcase) */}
      <div className="rounded-3xl border border-amber-400/50 bg-gradient-to-br from-amber-500/10 via-yellow-500/5 to-transparent dark:from-amber-500/15 dark:via-[#141008]/95 dark:to-[#0d0914] p-5 sm:p-6 space-y-4 shadow-[0_0_28px_rgba(245,158,11,0.1)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base sm:text-lg font-extrabold flex items-center gap-2 text-amber-700 dark:text-amber-300">
            <Crown className="w-5 h-5 text-amber-500" /> Top 5 Achievements
          </h2>
          {!privacy?.achievementsHidden && achievementSummary && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/15 px-3 py-1 text-[11px] font-mono-tabular font-extrabold text-amber-800 dark:text-amber-200">
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              Lv.{achievementSummary.level} · {achievementSummary.unlockedCount} / {achievementSummary.totalCount} Unlocked
            </span>
          )}
        </div>

        {privacy?.achievementsHidden ? (
          <div className="rounded-2xl border border-dashed border-amber-500/35 bg-white/60 dark:bg-black/25 px-4 py-6 text-center text-xs text-[var(--muted)] flex flex-col items-center gap-2">
            <Lock className="w-5 h-5 text-amber-500/80" />
            <span>This player has chosen to hide their achievements.</span>
          </div>
        ) : topAchievements.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-amber-500/30 bg-white/60 dark:bg-black/25 px-4 py-6 text-center text-xs text-[var(--muted)]">
            No achievements unlocked yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            {topAchievements.map((a, idx) => (
              <div
                key={a.id}
                className={`relative overflow-hidden rounded-2xl border p-3.5 flex flex-col justify-between gap-2.5 transition-transform hover:-translate-y-0.5 ${
                  idx === 0
                    ? "border-amber-400 bg-gradient-to-br from-amber-300/25 via-yellow-400/15 to-amber-500/10 dark:from-amber-400/25 dark:via-yellow-500/10 dark:to-amber-900/20 shadow-[0_0_24px_rgba(245,158,11,0.22)]"
                    : "border-amber-400/45 bg-gradient-to-br from-amber-500/10 to-yellow-500/5 dark:from-amber-500/12 dark:to-[#130f07]/90 shadow-sm"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="w-8 h-8 rounded-xl border border-amber-400/60 bg-gradient-to-br from-amber-400 to-yellow-500 text-slate-950 flex items-center justify-center shadow-sm shrink-0">
                    {idx === 0 ? <Crown className="w-4 h-4" /> : <Award className="w-4 h-4" />}
                  </div>
                  <span className="rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-mono-tabular font-extrabold text-amber-800 dark:text-amber-200">
                    #{idx + 1}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-amber-900 dark:text-amber-200 truncate">
                    {a.title}
                  </div>
                  <p className="text-[11px] text-[var(--muted)] line-clamp-2 mt-0.5">
                    {a.description}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-1 pt-1 border-t border-amber-400/20 text-[10px] font-mono-tabular">
                  <span className="inline-flex items-center gap-1 font-extrabold text-amber-700 dark:text-amber-300">
                    <Gem className="w-3 h-3 text-amber-500" />+{a.xp} XP
                  </span>
                  {a.unlockedAt && (
                    <span className="text-[var(--muted)]">
                      {new Date(a.unlockedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Per-Game Breakdown + Recent Matches */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="ctp-card space-y-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Gamepad2 className="w-4 h-4 text-violet-500" /> Game Statistics
          </h2>
          {privacy?.matchHistoryHidden ? (
            <p className="text-xs text-[var(--muted)] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" /> This player has hidden their game history.
            </p>
          ) : gameStats.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">No ranked games played yet.</p>
          ) : (
            <div className="space-y-2">
              {gameStats.map((g) => {
                const name = GAME_HELP_ENTRIES.find((c) => c.id === g.gameType)?.aliases[0] ?? g.gameType;
                return (
                  <div
                    key={g.gameType}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-sm font-bold">{name}</div>
                      <div className="text-[11px] text-[var(--muted)]">
                        {g.wins}W · {g.losses}L · Best {g.bestScore}
                      </div>
                    </div>
                    <div className="text-right font-mono-tabular">
                      <div className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">
                        {g.winRate}%
                      </div>
                      <div className="text-[10px] text-[var(--muted)]">{g.gamesPlayed} played</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="ctp-card space-y-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <History className="w-4 h-4 text-amber-500" /> Recent Matches
          </h2>
          {privacy?.matchHistoryHidden ? (
            <p className="text-xs text-[var(--muted)] flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5" /> This player has hidden their recent match history.
            </p>
          ) : recentMatches.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">No recent match history.</p>
          ) : (
            <div className="space-y-2">
              {recentMatches.map((m) => {
                const name = GAME_HELP_ENTRIES.find((c) => c.id === m.gameType)?.aliases[0] ?? m.gameType;
                return (
                  <div
                    key={m.id}
                    className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-sm font-bold">{name}</div>
                      <div className="text-[11px] text-[var(--muted)]">
                        Rank #{m.placement} of {m.playerCount} · {new Date(m.endedAt).toLocaleDateString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-tabular text-xs font-bold">{m.score} pts</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                          m.result === "win"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300"
                            : "bg-slate-500/15 text-[var(--muted)]"
                        }`}
                      >
                        {m.result === "win" && <Trophy className="w-3 h-3" />}
                        {m.result}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
