import { motion } from "framer-motion";
import { useEffect, useState } from "react";
import { useTheme } from "../context/ThemeContext";

export function GameMiniPreview({ gameId }: { gameId: string }) {
  const { reducedMotion, performanceMode } = useTheme();
  const stopAnimations = reducedMotion || performanceMode;
  const [tick, setTick] = useState(2);

  useEffect(() => {
    if (stopAnimations) {
      setTick(2);
      return;
    }
    const id = window.setInterval(() => setTick((t) => t + 1), 650);
    return () => window.clearInterval(id);
  }, [gameId, stopAnimations]);

  return (
    <div className="relative w-full h-32 rounded-xl border border-indigo-500/35 dark:border-indigo-500/50 bg-slate-50 dark:bg-[#0b101b] text-slate-900 dark:text-white overflow-hidden p-2.5 flex flex-col justify-between select-none shadow-inner">
      <div className="flex items-center justify-between text-[9px] font-extrabold uppercase tracking-wider text-indigo-600 dark:text-indigo-300">
        <span className="inline-flex items-center gap-1">
          <span className={`h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 ${stopAnimations ? "" : "animate-pulse"}`} />
          Gameplay Preview
        </span>
        <span className="text-slate-500 dark:text-white/50">{stopAnimations ? "Static Preview" : "Live Demo"}</span>
      </div>

      <div className="flex-1 flex items-center justify-center">
        {gameId === "imposter" && <ImposterMini tick={tick} stopAnimations={stopAnimations} />}
        {gameId === "word-chain" && <WordChainMini tick={tick} stopAnimations={stopAnimations} />}
        {gameId === "stopwatch" && <StopwatchMini stopAnimations={stopAnimations} />}
        {gameId === "trivia-blitz" && <TriviaMini tick={tick} />}
        {gameId === "guess-the-logo" && <LogoMini tick={tick} stopAnimations={stopAnimations} />}
        {gameId === "emoji-decoder" && <EmojiMini tick={tick} />}
        {gameId === "flag-frenzy" && <FlagMini tick={tick} />}
        {gameId === "spot-the-difference" && <SpotMini tick={tick} stopAnimations={stopAnimations} />}
        {gameId === "higher-or-lower" && <HigherLowerMini tick={tick} />}
        {gameId === "business-cities" && <BusinessMini tick={tick} />}
        {gameId === "dots-and-boxes" && <DotsMini tick={tick} />}
        {gameId === "football" && <FootballMini stopAnimations={stopAnimations} />}
        {gameId === "carrom" && <CarromMini stopAnimations={stopAnimations} />}
        {gameId === "atlas-drop" && <AtlasDropMini tick={tick} stopAnimations={stopAnimations} />}
      </div>
    </div>
  );
}

function ImposterMini({ tick, stopAnimations }: { tick: number; stopAnimations: boolean }) {
  const step = tick % 4;
  const roles = ["PIZZA", "PIZZA", "IMPOSTER", "PIZZA"];
  return (
    <div className="w-full grid grid-cols-4 gap-1.5 text-center">
      {roles.map((r, i) => {
        const isImp = r === "IMPOSTER";
        const highlighted = step >= 2 && isImp;
        return (
          <motion.div
            key={i}
            animate={stopAnimations ? undefined : { scale: highlighted ? 1.06 : 1 }}
            className={`rounded-lg border px-1 py-2 text-[9px] font-bold ${
              highlighted
                ? "border-rose-500 dark:border-rose-400 bg-rose-500/15 dark:bg-rose-500/25 text-rose-700 dark:text-rose-200"
                : "border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-800 dark:text-white/80"
            }`}
          >
            <div className="text-[8px] text-slate-500 dark:text-white/50">P{i + 1}</div>
            <div className="mt-0.5 truncate">{step === 0 ? "???" : r}</div>
          </motion.div>
        );
      })}
    </div>
  );
}

function WordChainMini({ tick, stopAnimations }: { tick: number; stopAnimations: boolean }) {
  const words = ["APPLE", "EAGLE", "EARTH", "HERO"];
  const visible = (tick % 4) + 1;
  return (
    <div className="flex flex-wrap items-center justify-center gap-1">
      {words.slice(0, visible).map((w, i) => (
        <motion.span
          key={w}
          initial={stopAnimations ? false : { scale: 0.7, opacity: 0 }}
          animate={stopAnimations ? undefined : { scale: 1, opacity: 1 }}
          className="rounded-md border border-emerald-500/40 dark:border-emerald-400/40 bg-emerald-500/15 px-1.5 py-1 text-[10px] font-extrabold tracking-wide text-slate-900 dark:text-white"
        >
          <span className="text-emerald-700 dark:text-emerald-300">{w[0]}</span>
          {w.slice(1, -1)}
          <span className="text-amber-600 dark:text-amber-300">{w[w.length - 1]}</span>
          {i < visible - 1 && <span className="ml-1 text-slate-400 dark:text-white/40">→</span>}
        </motion.span>
      ))}
    </div>
  );
}

function StopwatchMini({ stopAnimations }: { stopAnimations: boolean }) {
  const [ms, setMs] = useState(4980);
  useEffect(() => {
    if (stopAnimations) {
      setMs(4980);
      return;
    }
    const id = window.setInterval(() => {
      setMs((m) => (m >= 5400 ? 0 : m + 90));
    }, 50);
    return () => window.clearInterval(id);
  }, [stopAnimations]);
  const stopped = stopAnimations || ms >= 4950;
  const display = (stopped ? 4.98 : ms / 1000).toFixed(2);
  return (
    <div className="flex items-center gap-3">
      <div className="text-center">
        <div className="text-[9px] text-sky-600 dark:text-sky-300 font-bold">TARGET: 5.00s</div>
        <div className="font-mono text-2xl font-black tracking-tight">{display}s</div>
      </div>
      <div
        className={`rounded-lg px-2.5 py-1 text-[10px] font-extrabold ${
          stopped ? "bg-emerald-600 dark:bg-emerald-500 text-white" : "bg-rose-600 dark:bg-rose-500 text-white animate-pulse"
        }`}
      >
        {stopped ? "HIT! +0.02s" : "STOP"}
      </div>
    </div>
  );
}

function TriviaMini({ tick }: { tick: number }) {
  const answered = tick % 3 >= 1;
  const opts = ["Seoul", "Tokyo", "Kyoto", "Osaka"];
  return (
    <div className="w-full space-y-1.5">
      <div className="text-[10px] font-bold text-center text-violet-700 dark:text-violet-200">Capital of Japan?</div>
      <div className="grid grid-cols-2 gap-1">
        {opts.map((o) => {
          const win = answered && o === "Tokyo";
          return (
            <div
              key={o}
              className={`rounded-md border px-2 py-0.5 text-[9px] font-bold text-center ${
                win
                  ? "border-emerald-500 dark:border-emerald-400 bg-emerald-500/20 dark:bg-emerald-500/30 text-emerald-800 dark:text-emerald-200"
                  : "border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-700 dark:text-white/75"
              }`}
            >
              {o} {win ? "✓" : ""}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function LogoMini({ tick, stopAnimations }: { tick: number; stopAnimations: boolean }) {
  const revealed = tick % 3 >= 1;
  return (
    <div className="flex items-center gap-3">
      <motion.div
        animate={stopAnimations ? undefined : { filter: revealed ? "blur(0px)" : "blur(4px)" }}
        className="h-12 w-12 rounded-xl bg-amber-400/20 border border-amber-500/50 dark:border-amber-400/50 flex items-center justify-center font-black text-lg text-amber-600 dark:text-amber-300"
      >
        ✓
      </motion.div>
      <div className="space-y-1">
        <div className="text-[9px] text-slate-500 dark:text-white/60">Guess the brand</div>
        <div className="rounded-md border border-slate-200 dark:border-white/20 bg-white dark:bg-white/10 px-2.5 py-1 font-mono text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
          {revealed ? "NIKE ✓" : "NI_ _"}
        </div>
      </div>
    </div>
  );
}

function EmojiMini({ tick }: { tick: number }) {
  const solved = tick % 3 >= 1;
  return (
    <div className="text-center space-y-1.5">
      <div className="text-xl tracking-widest">🎬 🦁 👑</div>
      <div
        className={`inline-block rounded-md px-2.5 py-0.5 text-[10px] font-extrabold border ${
          solved
            ? "border-emerald-500 dark:border-emerald-400 bg-emerald-500/20 dark:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200"
            : "border-fuchsia-500/40 dark:border-fuchsia-400/40 bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-200"
        }`}
      >
        {solved ? "THE LION KING ✓" : "Decode the movie..."}
      </div>
    </div>
  );
}

function FlagMini({ tick }: { tick: number }) {
  const picked = tick % 3 >= 1;
  return (
    <div className="flex items-center gap-3">
      <div className="h-11 w-16 rounded-md overflow-hidden border border-slate-300 dark:border-white/20 flex flex-col">
        <div className="flex-1 bg-orange-500" />
        <div className="flex-1 bg-white flex items-center justify-center text-[8px] text-blue-800 font-bold">☸</div>
        <div className="flex-1 bg-emerald-600" />
      </div>
      <div className="grid grid-cols-2 gap-1 text-[9px] font-bold">
        <span className={`px-2 py-1 rounded border ${picked ? "border-emerald-500 dark:border-emerald-400 bg-emerald-500/20 dark:bg-emerald-500/30 text-emerald-800 dark:text-emerald-200" : "border-slate-200 dark:border-white/15 bg-white dark:bg-white/5"}`}>
          India {picked ? "✓" : ""}
        </span>
        <span className="px-2 py-1 rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-600 dark:text-white/60">Italy</span>
        <span className="px-2 py-1 rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-600 dark:text-white/60">Ireland</span>
        <span className="px-2 py-1 rounded border border-slate-200 dark:border-white/15 bg-white dark:bg-white/5 text-slate-600 dark:text-white/60">Niger</span>
      </div>
    </div>
  );
}

function SpotMini({ tick, stopAnimations }: { tick: number; stopAnimations: boolean }) {
  const found = tick % 3 >= 1;
  return (
    <div className="flex items-center gap-2">
      <div className="relative h-14 w-20 rounded-lg border border-white/20 bg-sky-900/40 flex items-center justify-center gap-2">
        <span className="text-base">🌲</span>
        <span className="text-base">🏠</span>
      </div>
      <div className="relative h-14 w-20 rounded-lg border border-white/20 bg-sky-900/40 flex items-center justify-center gap-2">
        <span className="text-base">🌲</span>
        <span className="text-base">🏡</span>
        {found && (
          <motion.span
            initial={stopAnimations ? false : { scale: 0.5 }}
            animate={stopAnimations ? undefined : { scale: 1.15 }}
            className="absolute right-2.5 top-2.5 h-6 w-6 rounded-full border-2 border-emerald-400"
          />
        )}
      </div>
    </div>
  );
}

function HigherLowerMini({ tick }: { tick: number }) {
  const revealed = tick % 3 >= 1;
  return (
    <div className="flex items-center gap-2 text-center">
      <div className="rounded-lg border border-slate-200 dark:border-white/20 bg-white dark:bg-white/5 px-2.5 py-1.5">
        <div className="text-[9px] text-slate-600 dark:text-white/70">Everest</div>
        <div className="text-xs font-extrabold text-amber-600 dark:text-amber-300">8,849m</div>
      </div>
      <span className="text-[10px] font-black text-slate-500 dark:text-white/50">VS</span>
      <div className="rounded-lg border border-orange-500/50 dark:border-orange-400/50 bg-orange-500/15 px-2.5 py-1.5">
        <div className="text-[9px] text-slate-600 dark:text-white/70">K2 Peak</div>
        <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
          {revealed ? "8,611m ✓" : "▼ LOWER?"}
        </div>
      </div>
    </div>
  );
}

function BusinessMini({ tick }: { tick: number }) {
  const step = tick % 4;
  return (
    <div className="w-full max-w-[230px] h-[84px] rounded-lg border-2 border-sky-500/50 bg-[#0d1b2a] grid grid-cols-5 grid-rows-3 gap-0.5 p-1 text-[7px] font-extrabold">
      {/* Top row */}
      <div className="rounded bg-emerald-500/25 border border-emerald-400/40 flex items-center justify-center text-emerald-300">START</div>
      <div className="relative rounded bg-white/5 border border-white/15 flex flex-col justify-between p-0.5 text-center">
        <span>DELHI</span>
        <span className="h-1 w-full rounded-full bg-rose-500" />
        {step === 0 && <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-1 ring-black" />}
      </div>
      <div className="rounded bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">LUCKY</div>
      <div className="relative rounded bg-white/5 border border-white/15 flex flex-col justify-between p-0.5 text-center">
        <span>MUMBAI</span>
        <span className="h-1 w-full rounded-full bg-sky-400" />
        {step === 1 && <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-1 ring-black" />}
      </div>
      <div className="rounded bg-rose-500/25 border border-rose-400/40 flex items-center justify-center text-rose-300">JAIL</div>

      {/* Middle row */}
      <div className="rounded bg-white/5 border border-white/15 flex items-center justify-center">GOA</div>
      <div className="col-span-3 rounded bg-sky-950/80 border border-sky-400/30 flex flex-col items-center justify-center px-1 text-center">
        <div className="text-[8px] font-black text-amber-300 tracking-wide">INDIAN BANKROLL</div>
        <div className="text-[7px] text-emerald-300">
          {step === 0 ? "Bought DELHI • ₹400" : step === 1 ? "MUMBAI Rent • -₹120" : step === 2 ? "LUCKY: Collect ₹200!" : "Roll Dice • ₹1,500"}
        </div>
      </div>
      <div className="relative rounded bg-white/5 border border-white/15 flex flex-col justify-between p-0.5 text-center">
        <span>JAIPUR</span>
        <span className="h-1 w-full rounded-full bg-emerald-400" />
        {step === 2 && <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-1 ring-black" />}
      </div>

      {/* Bottom row */}
      <div className="rounded bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300">CLUB</div>
      <div className="rounded bg-white/5 border border-white/15 flex items-center justify-center">PUNE</div>
      <div className="rounded bg-white/5 border border-white/15 flex items-center justify-center">KOCHI</div>
      <div className="relative rounded bg-white/5 border border-white/15 flex flex-col justify-between p-0.5 text-center">
        <span>SURAT</span>
        <span className="h-1 w-full rounded-full bg-amber-400" />
        {step === 3 && <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400 ring-1 ring-black" />}
      </div>
      <div className="rounded bg-amber-500/20 border border-amber-400/40 flex items-center justify-center text-amber-300">REST</div>
    </div>
  );
}

function DotsMini({ tick }: { tick: number }) {
  const step = tick % 4;
  return (
    <svg viewBox="0 0 100 64" className="h-16 w-28">
      <rect x="30" y="12" width="40" height="40" fill={step >= 3 ? "rgba(6,182,212,0.35)" : "transparent"} />
      <line x1="30" y1="12" x2="70" y2="12" stroke="#22d3ee" strokeWidth="3" />
      {step >= 1 && <line x1="70" y1="12" x2="70" y2="52" stroke="#22d3ee" strokeWidth="3" />}
      {step >= 2 && <line x1="70" y1="52" x2="30" y2="52" stroke="#f43f5e" strokeWidth="3" />}
      {step >= 3 && <line x1="30" y1="52" x2="30" y2="12" stroke="#22d3ee" strokeWidth="3" />}
      {step >= 3 && (
        <text x="50" y="36" textAnchor="middle" fill="#0891b2" fontSize="12" fontWeight="bold">
          P1
        </text>
      )}
      <circle cx="30" cy="12" r="3.5" className="fill-slate-900 dark:fill-white" />
      <circle cx="70" cy="12" r="3.5" className="fill-slate-900 dark:fill-white" />
      <circle cx="30" cy="52" r="3.5" className="fill-slate-900 dark:fill-white" />
      <circle cx="70" cy="52" r="3.5" className="fill-slate-900 dark:fill-white" />
    </svg>
  );
}

function FootballMini({ stopAnimations }: { stopAnimations: boolean }) {
  return (
    <div className="relative w-44 h-16 rounded-lg border border-emerald-400/50 bg-emerald-900/50 overflow-hidden">
      <div className="absolute inset-y-0 left-1/2 w-px bg-white/30" />
      <div className="absolute left-0 top-4 bottom-4 w-1.5 border border-white/60" />
      <div className="absolute right-0 top-4 bottom-4 w-1.5 border border-sky-400" />
      <motion.div
        animate={stopAnimations ? { x: 48 } : { x: [28, 70, 28] }}
        transition={stopAnimations ? undefined : { repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
        className="absolute top-6 h-4 w-4 rounded-full bg-sky-500 border border-white"
      />
      <motion.div
        animate={stopAnimations ? { x: 96, y: 24 } : { x: [48, 152, 48], y: [26, 20, 26] }}
        transition={stopAnimations ? undefined : { repeat: Infinity, duration: 1.8, ease: "easeInOut" }}
        className="absolute h-3 w-3 rounded-full bg-white shadow"
      />
    </div>
  );
}

function CarromMini({ stopAnimations }: { stopAnimations: boolean }) {
  return (
    <div className="relative h-16 w-16 rounded-lg border-4 border-[#5c3419] bg-[#c98f4e]">
      <span className="absolute top-0.5 left-0.5 h-2 w-2 rounded-full bg-black" />
      <span className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-black" />
      <span className="absolute bottom-0.5 left-0.5 h-2 w-2 rounded-full bg-black" />
      <span className="absolute bottom-0.5 right-0.5 h-2 w-2 rounded-full bg-black" />
      <motion.span
        animate={stopAnimations ? { x: 24, y: 22 } : { x: [24, 42, 24], y: [22, 4, 22] }}
        transition={stopAnimations ? undefined : { repeat: Infinity, duration: 1.5, ease: "easeOut" }}
        className="absolute h-2.5 w-2.5 rounded-full bg-[#f4efe0] border border-black/40"
      />
      <motion.span
        animate={stopAnimations ? { y: 46 } : { y: [46, 24, 46] }}
        transition={stopAnimations ? undefined : { repeat: Infinity, duration: 1.5, ease: "easeOut" }}
        className="absolute left-6 h-3 w-3 rounded-full bg-[#f0d47a] border border-black/60"
      />
    </div>
  );
}

function AtlasDropMini({ tick, stopAnimations }: { tick: number; stopAnimations: boolean }) {
  const step = stopAnimations ? 2 : tick % 4;
  return (
    <div className="relative w-full h-[88px] rounded-lg border border-emerald-500/40 bg-[#08150d] overflow-hidden">
      {/* Scenic 360 street view pan */}
      <motion.img
        src="/images/games/atlas-drop.jpg"
        alt=""
        animate={stopAnimations ? { x: 0 } : { x: step === 0 ? 0 : step === 1 ? -14 : step === 2 ? -6 : 6 }}
        transition={{ duration: 0.6, ease: "easeInOut" }}
        className="w-[116%] max-w-none h-full object-cover opacity-80"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-[#050d08]/90 via-transparent to-[#050d08]/60"
      />

      {/* Top micro HUD */}
      <div className="absolute top-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1 text-[9px] font-extrabold">
        <span className="rounded-full bg-black/75 border border-emerald-400/40 px-2 py-0.5 text-emerald-300">
          360° GLIDE
        </span>
        <span className="rounded-full bg-[#144119]/90 border border-white/20 px-2 py-0.5 font-mono-tabular text-amber-300">
          {step >= 2 ? "14 km · +4,940 pts" : `R1/5 · ${39 - step * 4}s`}
        </span>
      </div>

      {/* Simulated clicking road target oval */}
      {step <= 1 && (
        <motion.div
          animate={stopAnimations ? undefined : { scale: [0.85, 1.05, 0.85], opacity: [0.55, 0.95, 0.55] }}
          transition={stopAnimations ? undefined : { repeat: Infinity, duration: 1.2 }}
          className="absolute bottom-3 left-1/3 w-8 h-3.5 rounded-full border-2 border-white/85 bg-white/25 shadow-[0_0_12px_rgba(255,255,255,0.65)]"
        />
      )}

      {/* Animated corner WorldGuessr-style minimap & pin reveal */}
      <div className="absolute bottom-1.5 right-1.5 w-24 h-12 rounded-md border border-white/30 bg-[#77d1f6] overflow-hidden shadow-lg">
        <svg viewBox="0 0 96 48" className="w-full h-full" aria-hidden="true">
          <path d="M10 12 L25 9 L29 19 L17 24 Z" fill="#9de0a8" stroke="#53a068" strokeWidth="0.6" />
          <path d="M22 25 L32 28 L29 42 L21 38 Z" fill="#9de0a8" stroke="#53a068" strokeWidth="0.6" />
          <path d="M40 9 L66 7 L84 13 L79 28 L61 25 L48 37 L41 26 Z" fill="#a7e5b1" stroke="#53a068" strokeWidth="0.6" />
          <path d="M72 31 L85 33 L82 42 L71 39 Z" fill="#9de0a8" stroke="#53a068" strokeWidth="0.6" />
          {step >= 1 && (
            <circle cx="52" cy="18" r="2.8" fill="#22c55e" stroke="#ffffff" strokeWidth="1" />
          )}
          {step >= 2 && (
            <>
              <line x1="52" y1="18" x2="56" y2="16" stroke="#111827" strokeWidth="1.2" strokeDasharray="2 1.5" />
              <circle cx="56" cy="16" r="2.6" fill="#ffd700" stroke="#0b150e" strokeWidth="1" />
            </>
          )}
        </svg>
      </div>
    </div>
  );
}
