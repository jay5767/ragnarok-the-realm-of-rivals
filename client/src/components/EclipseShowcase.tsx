import { useState } from "react";
import { ArrowRight, Bell, Check, Loader2, Minus, Plus, Star } from "lucide-react";
import { useToast } from "./Toast";

export function EclipseShowcase() {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(false);
  const [fav, setFav] = useState(true);
  const [segment, setSegment] = useState<"day" | "week" | "month">("week");
  const [sliderVal, setSliderVal] = useState(68);
  const [stepperVal, setStepperVal] = useState(4);
  const [switchA, setSwitchA] = useState(true);
  const [switchB, setSwitchB] = useState(false);
  const [showAlert, setShowAlert] = useState(true);

  const handleLoad = () => {
    if (loading) return;
    setLoading(true);
    window.setTimeout(() => {
      setLoading(false);
      showToast("Saved", "success");
    }, 900);
  };

  return (
    <div className="ec-panel p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Eclipse UI Kit</h3>
          <p className="text-xs text-[var(--muted)]">
            Tactile glass &amp; metal components active across RAGNAROK.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="ec-badge ec-success">Active</span>
          <span className="ec-badge ec-tint">Pro</span>
        </div>
      </div>

      {/* Buttons */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => showToast("Continue clicked", "success")}
          className="ec-btn ec-primary"
        >
          <span>Continue</span>
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => showToast("Cancelled", "info")}
          className="ec-btn"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleLoad}
          aria-busy={loading}
          disabled={loading}
          className="ec-btn"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          <span>{loading ? "Saving..." : "Save"}</span>
        </button>
        <button
          type="button"
          aria-pressed={fav}
          aria-label="Favorite"
          onClick={() => setFav((v) => !v)}
          className="ec-btn ec-icon-btn"
          style={fav ? { color: "var(--ec-accent)" } : undefined}
        >
          <Star className="w-4 h-4" fill={fav ? "currentColor" : "none"} />
        </button>
        <button
          type="button"
          onClick={() => showToast("Toast triggered", "info")}
          className="ec-btn ec-ghost"
        >
          <Bell className="w-4 h-4" />
          <span>Notify</span>
        </button>
      </div>

      {/* Switches */}
      <div className="flex flex-wrap items-center gap-6">
        <label className="inline-flex items-center gap-3 text-xs font-medium cursor-pointer">
          <input
            type="checkbox"
            className="ec-switch"
            checked={switchA}
            onChange={(e) => setSwitchA(e.target.checked)}
          />
          <span>Enabled</span>
        </label>
        <label className="inline-flex items-center gap-3 text-xs font-medium cursor-pointer">
          <input
            type="checkbox"
            className="ec-switch"
            checked={switchB}
            onChange={(e) => setSwitchB(e.target.checked)}
          />
          <span>Muted</span>
        </label>
      </div>

      {/* Segmented control & Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="ec-segments" role="group" aria-label="Timeframe">
          {(["day", "week", "month"] as const).map((item) => (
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
            className="ec-btn ec-icon-btn ec-sm"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <span className="font-mono-tabular text-xs font-semibold px-2">{stepperVal}</span>
          <button
            type="button"
            onClick={() => setStepperVal((v) => Math.min(10, v + 1))}
            aria-label="Increase"
            className="ec-btn ec-icon-btn ec-sm"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Slider & Progress */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={100}
            value={sliderVal}
            onChange={(e) => setSliderVal(Number(e.target.value))}
            className="w-full"
          />
          <span className="font-mono-tabular text-xs w-10 text-right">{sliderVal}%</span>
        </div>
        <div className="ec-progress" role="progressbar" aria-valuenow={sliderVal} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${sliderVal}%` }} />
        </div>
      </div>

      {showAlert && (
        <div className="ec-alert" role="status">
          <span className="inline-flex items-center gap-2">
            <Check className="w-4 h-4" style={{ color: "var(--ec-ok)" }} />
            <span>Update available — circular View Transition theme reveal active.</span>
          </span>
          <button type="button" onClick={() => setShowAlert(false)} className="ec-btn ec-sm ec-ghost">
            Dismiss
          </button>
        </div>
      )}

      <div className="ec-accordion">
        <details>
          <summary>Eclipse UI tokens &amp; surfaces</summary>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            Uses Eclipse dark (#0e0e0f / #1b1a1b) and light (#f4f1ec / #faf8f5) surfaces, metallic champagne/obsidian primary pills, smoked/pearlescent glass buttons with polish sweep, and recessed fields.
          </p>
        </details>
      </div>
    </div>
  );
}
