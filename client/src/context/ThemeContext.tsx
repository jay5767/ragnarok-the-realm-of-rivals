import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";
export type ThemePreference = "light" | "dark" | "auto";
export type UiStyle = "ragnarok" | "eclipse";

interface ThemeContextValue {
  theme: Theme;
  themePreference: ThemePreference;
  toggleTheme: (originEl?: HTMLElement | null) => void;
  setTheme: (theme: ThemePreference, originEl?: HTMLElement | null) => void;
  uiStyle: UiStyle;
  setUiStyle: (style: UiStyle) => void;
  reducedMotion: boolean;
  setReducedMotion: (enabled: boolean) => void;
  performanceMode: boolean;
  setPerformanceMode: (enabled: boolean) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const STORAGE_KEY = "ctp-theme";
const UI_STYLE_KEY = "ragnarok-ui-style";
const REDUCED_MOTION_KEY = "ragnarok-reduced-motion";
const PERF_MODE_KEY = "ragnarok-performance-mode";

function getSystemTheme(): Theme {
  if (typeof window === "undefined") return "dark";
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function getInitialPreference(): ThemePreference {
  if (typeof window === "undefined") return "dark";
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === "light" || saved === "dark" || saved === "auto") return saved;
  return "auto";
}

function getInitialUiStyle(): UiStyle {
  if (typeof window === "undefined") return "ragnarok";
  const saved = localStorage.getItem(UI_STYLE_KEY);
  return saved === "eclipse" ? "eclipse" : "ragnarok";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themePreference, setThemePreference] = useState<ThemePreference>(getInitialPreference);
  const [systemTheme, setSystemTheme] = useState<Theme>(getSystemTheme);
  const [uiStyle, setUiStyleState] = useState<UiStyle>(getInitialUiStyle);
  const [reducedMotion, setReducedMotionState] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(REDUCED_MOTION_KEY) === "1";
  });
  const [performanceMode, setPerformanceModeState] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(PERF_MODE_KEY) === "1";
  });

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = () => setSystemTheme(mq.matches ? "dark" : "light");
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  const theme: Theme = themePreference === "auto" ? systemTheme : themePreference;

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
    document.documentElement.setAttribute("data-ec-theme", theme);
    localStorage.setItem(STORAGE_KEY, themePreference);
  }, [theme, themePreference]);

  useEffect(() => {
    document.documentElement.setAttribute("data-ui-style", uiStyle);
    localStorage.setItem(UI_STYLE_KEY, uiStyle);
  }, [uiStyle]);

  useEffect(() => {
    if (reducedMotion) {
      document.documentElement.setAttribute("data-reduced-motion", "true");
    } else {
      document.documentElement.removeAttribute("data-reduced-motion");
    }
    localStorage.setItem(REDUCED_MOTION_KEY, reducedMotion ? "1" : "0");
  }, [reducedMotion]);

  useEffect(() => {
    if (performanceMode) {
      document.documentElement.setAttribute("data-performance-mode", "true");
    } else {
      document.documentElement.removeAttribute("data-performance-mode");
    }
    localStorage.setItem(PERF_MODE_KEY, performanceMode ? "1" : "0");
  }, [performanceMode]);

  const applyThemeWithReveal = (nextPref: ThemePreference, originEl?: HTMLElement | null) => {
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    const canReveal =
      uiStyle === "eclipse" &&
      !reducedMotion &&
      typeof doc.startViewTransition === "function" &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (!canReveal || !doc.startViewTransition) {
      setThemePreference(nextPref);
      return;
    }

    const rect = originEl?.getBoundingClientRect();
    const x = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
    const y = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
    const endRadius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const vt = doc.startViewTransition(() => {
      setThemePreference(nextPref);
    });
    void vt.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [
              `circle(0px at ${x}px ${y}px)`,
              `circle(${endRadius}px at ${x}px ${y}px)`,
            ],
          },
          {
            duration: 680,
            easing: "cubic-bezier(0.22, 1, 0.36, 1)",
            pseudoElement: "::view-transition-new(root)",
          }
        );
      })
      .catch(() => {});
  };

  const setTheme = (next: ThemePreference, originEl?: HTMLElement | null) =>
    applyThemeWithReveal(next, originEl);
  const toggleTheme = (originEl?: HTMLElement | null) =>
    applyThemeWithReveal(theme === "light" ? "dark" : "light", originEl);
  const setUiStyle = (style: UiStyle) => setUiStyleState(style);
  const setReducedMotion = (enabled: boolean) => setReducedMotionState(enabled);
  const setPerformanceMode = (enabled: boolean) => setPerformanceModeState(enabled);

  return (
    <ThemeContext.Provider
      value={{
        theme,
        themePreference,
        toggleTheme,
        setTheme,
        uiStyle,
        setUiStyle,
        reducedMotion,
        setReducedMotion,
        performanceMode,
        setPerformanceMode,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside ThemeProvider");
  return ctx;
}
