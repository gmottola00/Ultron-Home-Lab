import { TONE_COLOR } from "../ui/tone";

/**
 * Ultron's eye: a ring around a red core. It breathes while a run is live, so
 * "working" reads at a glance without a spinner.
 */
export function UltronCore({ size = 28, live = false, tone }: { size?: number; live?: boolean; tone?: "ok" | "warn" | "bad" | "idle" }) {
  if (tone) return <StatusEye size={size} tone={tone} />;
  return (
    <span
      aria-hidden
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full bg-ink-950 ${live ? "pulse-core" : "glow-box"}`}
      style={{ width: size, height: size }}
    >
      <span
        className={`absolute inset-[3px] rounded-full border border-dashed border-ultron-500/60 ${live ? "spin-slow" : ""}`}
      />
      <span
        className="rounded-full bg-ultron-500 shadow-[0_0_10px_2px] shadow-ultron-500/70"
        style={{ width: size * 0.3, height: size * 0.3 }}
      />
    </span>
  );
}

/** The same eye as the lab's own light: its colour is the answer to "is everything fine?". */
function StatusEye({ size, tone }: { size: number; tone: "ok" | "warn" | "bad" | "idle" }) {
  const color = TONE_COLOR[tone];
  return (
    <span
      aria-hidden
      className="relative inline-flex shrink-0 items-center justify-center rounded-full border bg-ink-950 transition-[border-color,box-shadow] duration-500"
      style={{ width: size, height: size, borderColor: color, boxShadow: `0 0 48px -4px color-mix(in oklch, ${color} 60%, transparent)` }}
    >
      <span
        className="absolute inset-[8%] rounded-full border border-dashed"
        style={{ borderColor: `color-mix(in oklch, ${color} 65%, transparent)` }}
      />
      <span
        className="rounded-full transition-colors duration-500"
        style={{ width: size * 0.3, height: size * 0.3, background: color, boxShadow: `0 0 28px ${color}` }}
      />
    </span>
  );
}
