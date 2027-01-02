import { getAvatarPreset, isCustomAvatarDataUrl, type AvatarMotionStyle } from "@ctp/shared";
import { AnimeAvatarFxOverlay } from "./AnimeAvatarArt";

interface PlayerAvatarProps {
  avatarId?: string | null;
  initials: string;
  size?: "xs" | "sm" | "md" | "lg";
  animated?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<PlayerAvatarProps["size"]>, string> = {
  xs: "w-6 h-6 text-[10px]",
  sm: "w-8 h-8 text-xs",
  md: "w-11 h-11 text-sm",
  lg: "w-14 h-14 text-base",
};

function getMotionCssClass(style: AvatarMotionStyle): string {
  switch (style) {
    case "pirate-rock":
    case "wind-sway":
    case "cool-tilt":
    case "cute-tilt":
    case "frost-sway":
    case "neko-nod":
    case "panda-sway":
    case "curse-lean":
      return "ctp-av-rock";
    case "flame-pulse":
    case "power-surge":
    case "blaze-stand":
    case "royal-pulse":
    case "sun-breath":
      return "ctp-av-pulse";
    case "lightning-snap":
    case "thunder-buzz":
    case "assassin-dash":
      return "ctp-av-buzz";
    case "slime-jelly":
      return "ctp-av-jelly";
    default:
      return "ctp-av-bob";
  }
}

export function PlayerAvatar({
  avatarId,
  initials,
  size = "sm",
  animated = true,
  className = "",
}: PlayerAvatarProps) {
  const isCustomPhoto = isCustomAvatarDataUrl(avatarId);
  const preset = getAvatarPreset(avatarId);
  const isInitials = !isCustomPhoto && preset.id === "initials";
  const cssMotion = animated ? getMotionCssClass(preset.motion) : "";

  return (
    <div
      style={
        isInitials
          ? undefined
          : isCustomPhoto
            ? {
                borderColor: "#38bdf8",
                boxShadow: "0 0 10px rgba(56, 189, 248, 0.4)",
              }
            : {
                backgroundColor: preset.bg,
                borderColor: `${preset.glow}cc`,
                boxShadow: animated ? `0 0 10px ${preset.glow}45` : undefined,
              }
      }
      className={`relative ${SIZE_CLASSES[size]} rounded-full border-2 flex items-center justify-center shrink-0 font-mono-tabular font-bold select-none overflow-hidden transition-transform duration-150 hover:scale-110 ${
        isInitials
          ? "border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
          : "text-white shadow-sm"
      } ${className}`}
      aria-hidden="true"
    >
      {isCustomPhoto ? (
        <img
          src={avatarId}
          alt={initials}
          decoding="async"
          className={`w-full h-full object-cover ${animated ? "ctp-av-pulse" : ""}`}
        />
      ) : isInitials ? (
        initials
      ) : preset.id === "noobie" ? (
        <>
          <svg
            viewBox="0 0 64 64"
            className={`w-full h-full ${cssMotion}`}
            role="img"
            aria-label="Noobie"
          >
            <defs>
              <linearGradient id="noobie-bg" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#166534" />
                <stop offset="100%" stopColor="#0f291e" />
              </linearGradient>
              <linearGradient id="noobie-skin" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fde047" />
                <stop offset="100%" stopColor="#f59e0b" />
              </linearGradient>
            </defs>
            <rect width="64" height="64" rx="32" fill="url(#noobie-bg)" />
            {/* Sprout stem & two fresh rookie leaves */}
            <path d="M32 22 C32 15, 32 13, 32 10" stroke="#4ade80" strokeWidth="3" strokeLinecap="round" fill="none" />
            <path d="M32 14 C25 8, 19 10, 22 16 C24 19, 29 18, 32 14 Z" fill="#4ade80" />
            <path d="M32 13 C39 7, 45 9, 42 15 C40 18, 35 17, 32 13 Z" fill="#86efac" />
            {/* Classic Noobie rookie head */}
            <circle cx="32" cy="36" r="16" fill="url(#noobie-skin)" stroke="#14532d" strokeWidth="2" />
            {/* Wide-eyed rookie expression */}
            <circle cx="26" cy="34" r="2.6" fill="#0f172a" />
            <circle cx="38" cy="34" r="2.6" fill="#0f172a" />
            <circle cx="26.8" cy="33.2" r="0.9" fill="#ffffff" />
            <circle cx="38.8" cy="33.2" r="0.9" fill="#ffffff" />
            {/* Rosy cheeks + cheerful rookie smile */}
            <ellipse cx="22.5" cy="38.5" rx="2.4" ry="1.3" fill="#fb7185" opacity="0.7" />
            <ellipse cx="41.5" cy="38.5" rx="2.4" ry="1.3" fill="#fb7185" opacity="0.7" />
            <path d="M27.5 40.5 Q32 44.5 36.5 40.5" stroke="#0f172a" strokeWidth="2.2" strokeLinecap="round" fill="none" />
            {/* Tiny NOOB tag pill at bottom */}
            <rect x="18" y="49" width="28" height="10" rx="5" fill="#22c55e" stroke="#052e16" strokeWidth="1.2" />
            <text
              x="32"
              y="56.3"
              textAnchor="middle"
              fontSize="6.5"
              fontWeight="900"
              fontFamily="system-ui, sans-serif"
              fill="#052e16"
            >
              NOOB
            </text>
          </svg>
          {animated && <AnimeAvatarFxOverlay fx={preset.fx} glow={preset.glow} />}
        </>
      ) : (
        <>
          <img
            src={`/avatars/${preset.id}.jpg`}
            alt={preset.label}
            loading="lazy"
            decoding="async"
            className={`w-full h-full object-cover ${cssMotion}`}
          />
          {animated && <AnimeAvatarFxOverlay fx={preset.fx} glow={preset.glow} />}
        </>
      )}
    </div>
  );
}
