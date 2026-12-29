import { useState } from "react";
import { Bell, Check, Loader2, Minus, Plus, Sparkles } from "lucide-react";
import { useToast } from "./Toast";
import { SpringSwitch } from "./SpringSwitch";

export function EclipseShowcase() {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [segment, setSegment] = useState<"all" | "active" | "saved">("all");
  const [sliderVal, setSliderVal] = useState(72);
  const [stepperVal, setStepperVal] = useState(4);
  const [switchA, setSwitchA] = useState(true);
  const [showAlert, setShowAlert] = useState(true);

  const handleLoad = () => {
    if (loading) return;
    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      showToast("Eclipse UI action completed", "success");
    }, 900);
  };

  return (
    <div className="ec-panel rounded-2xl border border-[var(--border)] p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" />
            <span>Eclipse UI Components</span>
          </h3>
          <p className="text-xs text-[var(--muted)]">
            Tactile glass &amp; metal controls active across the entire site.
          </p>
        </div>
        <span className="ec-badge">
          <Check className="w-3 h-3" /> Active Kit
        </span>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => showToast("Primary Eclipse action", "success")}
          className="ec-btn ec-primary"
        >
          <Bell className="w-3.5 h-3.5" />
          <span>Primary</span>
        </button>
        <button
          type="button"
          onClick={handleLoad}
          aria-busy={loading}
          disabled={loading}
          className="ec-btn"
        >
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
          <span>{loading ? "Syncing..." : "Loading Button"}</span>
        </button>
        <button
          type="button"
          onClick={() => showToast("Ghost action triggered", "info")}
          className="ec-btn ec-ghost"
        >
          Ghost
        </button>
      </div>

      {/* Segmented control & Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="ec-segmented" role="group" aria-label="Eclipse segmented control">
          {(["all", "active", "saved"] as const).map((item) => (
            <button
              key={item}
              type="button"
              aria-pressed={segment === item}
              onClick={() => setSegment(item)}
              className="capitalize"
            >
              {item}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center gap-2">
          <button
            type="button"
            onClick={() => setStepperVal((v) => Math.max(1, v - 1))}
            aria-label="Decrease"
            className="ec-btn ec-sm"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono-tabular text-xs font-bold px-2">{stepperVal}</span>
          <button
            type="button"
            onClick={() => setStepperVal((v) => Math.min(10, v + 1))}
            aria-label="Increase"
            className="ec-btn ec-sm"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Slider & Progress */}
      <div className="space-y-3">
        <div className="space-y-1">
          <div className="flex justify-between text-xs font-semibold">
            <span>Tactile Slider &amp; Progress</span>
            <span className="font-mono-tabular">{sliderVal}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={sliderVal}
            onChange={(e) => setSliderVal(Number(e.target.value))}
            className="w-full"
          />
        </div>
        <div className="ec-progress" role="progressbar" aria-valuenow={sliderVal} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${sliderVal}%` }} />
        </div>
      </div>

      {/* Switch & Alert */}
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold">Glass Switch</span>
        <SpringSwitch checked={switchA} ariaLabel="Glass Switch" onChange={setSwitchA} />
      </div>

      {showAlert && (
        <div className="ec-alert" role="status">
          <span>Circular View Transition theme reveal is enabled for Light/Dark toggles.</span>
          <button type="button" onClick={() => setShowAlert(false)} className="ec-btn ec-sm ec-ghost">
            Dismiss
          </button>
        </div>
      )}

      {/* Accordion */}
      <div className="ec-accordion space-y-2">
        <details>
          <summary>How Eclipse UI applies across RAGNAROK</summary>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Selecting Eclipse UI updates buttons, cards, glass panels, inputs, navigation bars, and theme transitions across every page and game lobby while keeping your saved data intact.
          </p>
        </details>
      </div>
    </div>
  );
}
