import { useId } from "react";

/**
 * Ultron's eye, small: a steel rim, an iris and a lit core. The light breathes
 * while a run is live, so "working" reads at a glance without a spinner.
 * `tone="warn"` turns it amber: it is waiting for you.
 */
export function UltronCore({ size = 28, live = false, tone }: { size?: number; live?: boolean; tone?: "warn" }) {
  const id = useId().replace(/\W/g, "");
  const light = tone === "warn" ? "var(--color-amber-400)" : "var(--color-ultron-500)";
  return (
    <svg aria-hidden viewBox="-50 -50 100 100" width={size} height={size} className="shrink-0 overflow-visible">
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="var(--color-steel-400)" />
          <stop offset="0.45" stopColor="var(--color-ink-800)" />
          <stop offset="1" stopColor="var(--color-ink-900)" />
        </linearGradient>
        <radialGradient id={`${id}i`}>
          <stop offset="0.3" stopColor={light} stopOpacity="0.85" />
          <stop offset="0.7" stopColor={light} stopOpacity="0.25" />
          <stop offset="1" stopColor={light} stopOpacity="0.04" />
        </radialGradient>
        <radialGradient id={`${id}c`} cx="0.42" cy="0.38">
          <stop offset="0" stopColor="#fff1ec" />
          <stop offset="0.35" stopColor={light} />
          <stop offset="1" stopColor={light} />
        </radialGradient>
      </defs>
      <circle r="48" fill="var(--color-ink-950)" stroke={`url(#${id}m)`} strokeWidth="4" />
      <circle r="40" fill={`url(#${id}i)`} className={live ? "pulse-core" : undefined} />
      <circle r="21" fill="var(--color-ink-950)" />
      <circle r="13" fill={`url(#${id}c)`} />
    </svg>
  );
}
