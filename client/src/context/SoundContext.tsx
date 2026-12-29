import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  isHapticsEnabled,
  setHapticsEnabled,
  triggerHaptic,
  type HapticKind,
} from "../utils/haptics";

export type SoundKind =
  | "tap"
  | "success"
  | "error"
  | "tick"
  | "notify"
  | "dice"
  | "piece"
  | "emote_not_me"
  | "emote_same"
  | "emote_agree"
  | "emote_hahahha"
  | "emote_gg"
  | "emote_lol"
  | "emote_looser"
  | "emote_clutch"
  | "emote_rip"
  | "emote_cap"
  | "emote_goat"
  | "emote_cooked"
  | "emote_w"
  | "emote_l"
  | "emote_cmon_bruh"
  | "emote_stupid"
  | "emote_faaah"
  | "emote_vine_boom"
  | "emote_fart"
  | "emote_anime_wow"
  | "emote_aayein"
  | "emote_alag_level"
  | "emote_rizz";

interface SoundContextValue {
  soundOn: boolean;
  toggleSound: () => void;
  hapticsOn: boolean;
  toggleHaptics: () => void;
  sfxVolume: number;
  setSfxVolume: (vol: number) => void;
  unlockAudio: () => void;
  playSound: (kind: SoundKind) => void;
}

const SoundContext = createContext<SoundContextValue | null>(null);
const SOUND_KEY = "ctp-sound";
const SFX_VOL_KEY = "ragnarok-sfx-volume";

const SAMPLE_URLS: Partial<Record<SoundKind, string>> = {
  dice: "/sounds/dice-roll.mp3",
  piece: "/sounds/piece-step.mp3",
  notify: "/sounds/notification.mp3",
  emote_not_me: "/sounds/emotes/not-me.mp3",
  emote_same: "/sounds/emotes/same.mp3",
  emote_agree: "/sounds/emotes/agree.mp3",
  emote_hahahha: "/sounds/emotes/hahahha.mp3",
  emote_gg: "/sounds/emotes/gg.mp3",
  emote_lol: "/sounds/emotes/lol.mp3",
  emote_looser: "/sounds/emotes/looser.mp3",
  emote_clutch: "/sounds/emotes/clutch.mp3",
  emote_rip: "/sounds/emotes/rip.mp3",
  emote_cap: "/sounds/emotes/cap.mp3",
  emote_goat: "/sounds/emotes/goat.mp3",
  emote_cooked: "/sounds/emotes/cooked.mp3",
  emote_w: "/sounds/emotes/w.mp3",
  emote_l: "/sounds/emotes/l.mp3",
  emote_cmon_bruh: "/sounds/emotes/cmon-bruh.mp3",
  emote_stupid: "/sounds/emotes/stupid.mp3",
  emote_faaah: "/sounds/emotes/faaah.mp3",
  emote_vine_boom: "/sounds/emotes/vine-boom.mp3",
  emote_fart: "/sounds/emotes/fart.mp3",
  emote_anime_wow: "/sounds/emotes/anime-wow.mp3",
  emote_aayein: "/sounds/emotes/aayein.mp3",
  emote_alag_level: "/sounds/emotes/alag-level.mp3",
  emote_rizz: "/sounds/emotes/rizz.mp3",
};

export function SoundProvider({ children }: { children: ReactNode }) {
  const [soundOn, setSoundOn] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(SOUND_KEY) !== "off";
  });
  const [hapticsOn, setHapticsOn] = useState<boolean>(() => isHapticsEnabled());
  const [sfxVolume, setSfxVolumeState] = useState<number>(() => {
    if (typeof window === "undefined") return 0.8;
    const rawStr = localStorage.getItem(SFX_VOL_KEY);
    if (rawStr === null || rawStr.trim() === "") return 0.8;
    const raw = Number(rawStr);
    return Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : 0.8;
  });
  const setSfxVolume = useCallback((vol: number) => {
    const clamped = Math.max(0, Math.min(1, vol));
    setSfxVolumeState(clamped);
    localStorage.setItem(SFX_VOL_KEY, String(clamped));
  }, []);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const bufferCacheRef = useRef<Map<SoundKind, AudioBuffer>>(new Map());
  const loadingRef = useRef<Set<SoundKind>>(new Set());
  const activeEmoteStopRef = useRef<(() => void) | null>(null);

  const ensureContext = useCallback((): AudioContext | null => {
    if (typeof window === "undefined") return null;
    if (!audioCtxRef.current) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      audioCtxRef.current = new Ctx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }
    return ctx;
  }, []);

  const preloadSample = useCallback(
    (kind: SoundKind) => {
      const url = SAMPLE_URLS[kind];
      if (!url || bufferCacheRef.current.has(kind) || loadingRef.current.has(kind)) return;
      const ctx = ensureContext();
      if (!ctx) return;
      loadingRef.current.add(kind);
      fetch(url)
        .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error("Audio fetch failed"))))
        .then((raw) => ctx.decodeAudioData(raw))
        .then((decoded) => {
          bufferCacheRef.current.set(kind, decoded);
        })
        .catch(() => {})
        .finally(() => {
          loadingRef.current.delete(kind);
        });
    },
    [ensureContext]
  );

  const preloadAllSamples = useCallback(() => {
    for (const kind of Object.keys(SAMPLE_URLS) as SoundKind[]) {
      preloadSample(kind);
    }
  }, [preloadSample]);

  useEffect(() => {
    if (!soundOn || typeof window === "undefined") return;
    preloadSample("dice");
    preloadSample("piece");
    preloadSample("notify");
    const timer = window.setTimeout(() => {
      preloadAllSamples();
    }, 600);
    const onFirstGesture = () => {
      ensureContext();
      preloadAllSamples();
    };
    window.addEventListener("pointerdown", onFirstGesture, { once: true, passive: true });
    window.addEventListener("keydown", onFirstGesture, { once: true, passive: true });
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", onFirstGesture);
      window.removeEventListener("keydown", onFirstGesture);
    };
  }, [soundOn, ensureContext, preloadSample, preloadAllSamples]);

  const unlockAudio = useCallback(() => {
    if (!soundOn) return;
    ensureContext();
    preloadAllSamples();
  }, [soundOn, ensureContext, preloadAllSamples]);

  const toggleSound = useCallback(() => {
    setSoundOn((prev) => {
      const next = !prev;
      localStorage.setItem(SOUND_KEY, next ? "on" : "off");
      return next;
    });
  }, []);

  const toggleHaptics = useCallback(() => {
    setHapticsOn((prev) => {
      const next = !prev;
      setHapticsEnabled(next);
      if (next) triggerHaptic("tap");
      return next;
    });
  }, []);

  const playSound = useCallback(
    (kind: SoundKind) => {
      const isEmote = kind.startsWith("emote_");
      if (hapticsOn) {
        triggerHaptic(isEmote ? "tap" : (kind as HapticKind));
      }
      if (!soundOn || typeof window === "undefined") return;
      try {
        const ctx = ensureContext();

        const url = SAMPLE_URLS[kind];
        if (url) {
          if (isEmote) {
            activeEmoteStopRef.current?.();
            activeEmoteStopRef.current = null;
          }
          const cached = bufferCacheRef.current.get(kind);
          const baseVol = isEmote ? 0.38 : kind === "dice" ? 0.78 : kind === "piece" ? 0.72 : 0.65;
          const finalVol = Math.max(0, Math.min(1, baseVol * sfxVolume));
          if (ctx && cached) {
            const source = ctx.createBufferSource();
            const gain = ctx.createGain();
            source.buffer = cached;
            gain.gain.setValueAtTime(finalVol, ctx.currentTime);
            source.connect(gain);
            gain.connect(ctx.destination);
            source.start(0);
            if (isEmote) {
              activeEmoteStopRef.current = () => {
                try {
                  source.stop();
                } catch {
                  // ignore
                }
              };
            }
            return;
          }
          preloadSample(kind);
          const audio = new Audio(url);
          audio.volume = finalVol;
          if (isEmote) {
            activeEmoteStopRef.current = () => {
              audio.pause();
              audio.currentTime = 0;
            };
          }
          void audio.play().catch(() => {});
          return;
        }

        if (!ctx) return;
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);

        if (kind === "tap") {
          osc.frequency.setValueAtTime(520, now);
          gain.gain.setValueAtTime(0.05, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
          osc.start(now);
          osc.stop(now + 0.06);
        } else if (kind === "tick") {
          osc.frequency.setValueAtTime(760, now);
          gain.gain.setValueAtTime(0.04, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
          osc.start(now);
          osc.stop(now + 0.04);
        } else if (kind === "success") {
          osc.frequency.setValueAtTime(523, now);
          osc.frequency.setValueAtTime(659, now + 0.08);
          gain.gain.setValueAtTime(0.07, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
          osc.start(now);
          osc.stop(now + 0.2);
        } else if (kind === "error") {
          osc.type = "triangle";
          osc.frequency.setValueAtTime(220, now);
          osc.frequency.setValueAtTime(170, now + 0.09);
          gain.gain.setValueAtTime(0.08, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
          osc.start(now);
          osc.stop(now + 0.2);
        } else {
          osc.frequency.setValueAtTime(587, now);
          gain.gain.setValueAtTime(0.05, now);
          gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
          osc.start(now);
          osc.stop(now + 0.12);
        }
      } catch {
        // Ignore audio context blocks
      }
    },
    [soundOn, hapticsOn, sfxVolume, ensureContext, preloadSample]
  );

  return (
    <SoundContext.Provider
      value={{ soundOn, toggleSound, hapticsOn, toggleHaptics, sfxVolume, setSfxVolume, unlockAudio, playSound }}
    >
      {children}
    </SoundContext.Provider>
  );
}

export function useSound() {
  const ctx = useContext(SoundContext);
  if (!ctx) throw new Error("useSound must be used inside SoundProvider");
  return ctx;
}
