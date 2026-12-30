import { useMemo } from "react";

const point = (radius: number, turn: number) => {
  const angle = turn * 2 * Math.PI;
  return `${(radius * Math.sin(angle)).toFixed(1)} ${(-radius * Math.cos(angle)).toFixed(1)}`;
};

/** One leaf of the iris: a sliver between two radii, twisted like a shutter's. */
function leaf(index: number, count: number) {
  const width = 0.74 / count;
  const at = index / count;
  const twist = 0.045;
  return `M${point(196, at)}L${point(404, at + twist)}A404 404 0 0 1 ${point(404, at + twist + width)}L${point(196, at + width)}Z`;
}

/**
 * Ultron's eye as the lab itself: one leaf of the iris per pod, and a pod that
 * is not well burns white. It is the only source of light on the page.
 *
 * `awake` false is an eye that sees nothing: no light when the lab cannot be read.
 */
export function EyeScene({
  pods,
  unwell,
  awake = true,
  className = "",
}: {
  pods: number;
  unwell: number;
  awake?: boolean;
  className?: string;
}) {
  const count = Math.max(pods, 1);
  const leaves = useMemo(() => Array.from({ length: count }, (_, i) => leaf(i, count)), [count]);
  // Spread around, so three bad pods read as three and not as one wide mark.
  const hot = useMemo(
    () => new Set(Array.from({ length: Math.min(unwell, count) }, (_, i) => Math.floor((i * count) / unwell + count * 0.58) % count)),
    [unwell, count],
  );

  return (
    <svg
      aria-hidden
      viewBox="-500 -500 1000 1000"
      className={`pointer-events-none overflow-visible ${awake ? "" : "opacity-60 saturate-0"} ${className}`}
    >
      <defs>
        <radialGradient id="eye-halo">
          <stop offset="0" stopColor="var(--color-ultron-500)" stopOpacity="0.36" />
          <stop offset="0.45" stopColor="var(--color-ultron-600)" stopOpacity="0.13" />
          <stop offset="1" stopColor="var(--color-ultron-700)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="eye-steel" x1="0.1" y1="0" x2="0.75" y2="1">
          <stop offset="0" stopColor="var(--color-steel-300)" stopOpacity="0.75" />
          <stop offset="0.3" stopColor="var(--color-steel-600)" stopOpacity="0.5" />
          <stop offset="0.6" stopColor="var(--color-ink-850)" />
          <stop offset="1" stopColor="var(--color-ultron-700)" stopOpacity="0.6" />
        </linearGradient>
        <linearGradient id="eye-housing" x1="0.2" y1="0" x2="0.7" y2="1">
          <stop offset="0" stopColor="oklch(0.3 0.016 245)" />
          <stop offset="0.5" stopColor="oklch(0.17 0.012 20)" />
          <stop offset="1" stopColor="oklch(0.12 0.01 20)" />
        </linearGradient>
        <radialGradient id="eye-iris" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="410">
          <stop offset="0.46" stopColor="oklch(0.72 0.23 28)" />
          <stop offset="0.66" stopColor="oklch(0.46 0.19 25)" />
          <stop offset="1" stopColor="oklch(0.2 0.06 22)" />
        </radialGradient>
        <radialGradient id="eye-hot" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="410">
          <stop offset="0.46" stopColor="#ffffff" />
          <stop offset="1" stopColor="oklch(0.84 0.1 45)" />
        </radialGradient>
        <radialGradient id="eye-core">
          <stop offset="0" stopColor="#fff4ef" />
          <stop offset="0.22" stopColor="oklch(0.8 0.16 30)" />
          <stop offset="0.5" stopColor="var(--color-ultron-500)" />
          <stop offset="0.72" stopColor="var(--color-ultron-600)" stopOpacity="0.35" />
          <stop offset="1" stopColor="var(--color-ultron-600)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="eye-glint" x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.5" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {awake && <circle r="780" fill="url(#eye-halo)" />}
      <circle r="478" fill="url(#eye-housing)" />
      <circle r="478" fill="none" stroke="url(#eye-steel)" strokeWidth="3" />
      <circle r="420" fill="oklch(0.09 0.01 20)" stroke="url(#eye-steel)" strokeWidth="2" />
      <g className="iris-turn">
        {leaves.map((d, i) => (
          <path key={i} d={d} fill={hot.has(i) ? "url(#eye-hot)" : "url(#eye-iris)"} />
        ))}
      </g>
      <circle r="184" fill="oklch(0.08 0.01 20)" stroke="url(#eye-steel)" strokeWidth="2" />
      <circle r="150" fill="url(#eye-core)" />
      <path
        d={`M${point(446, 0.8)}A446 446 0 0 1 ${point(446, 0.98)}`}
        fill="none"
        stroke="url(#eye-glint)"
        strokeWidth="5"
        strokeLinecap="round"
      />
      <path
        d={`M${point(128, 0.82)}A128 128 0 0 1 ${point(128, 0.95)}`}
        fill="none"
        stroke="url(#eye-glint)"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </svg>
  );
}
