import type { ReactNode } from "react";
import type { Tone } from "../../lib/console/derive";
import { TONE } from "../ui/tone";
import { GlowDot } from "./marks";

export interface Readout {
  label: string;
  value: ReactNode;
  sub: ReactNode;
  tone: Tone;
}

/**
 * The numbers that answer "is anything wrong" before you scroll, in one panel.
 * An odd count would leave a hole in the two-column grid, so the last readout
 * takes the whole row.
 */
export function Readouts({ readouts }: { readouts: Readout[] }) {
  return (
    <div className="panel grid grid-cols-2 gap-y-6 px-4 py-6 sm:px-6 lg:grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] [&>:last-child:nth-child(odd)]:col-span-2 lg:[&>:last-child:nth-child(odd)]:col-span-1">
      {readouts.map((r) => (
        <div
          key={r.label}
          className="flex min-w-0 flex-col gap-1 pr-3"
        >
          <p className="flex items-center gap-2 text-[10px] text-ink-400 md:whitespace-nowrap">
            <GlowDot tone={r.tone} size="sm" />
            <span className="first-letter:uppercase">{r.label}</span>
          </p>
          <p
            className={`font-display text-[2rem] leading-10 font-semibold tracking-[-0.01em] tabular-nums md:text-5xl md:leading-14 ${r.tone === "bad" || r.tone === "warn" ? TONE[r.tone].text : "text-white"}`}
          >
            {r.value}
          </p>
          <p className="min-h-[1lh] truncate text-sm text-ink-500">{r.sub}</p>
        </div>
      ))}
    </div>
  );
}

/** A ring gauge: the arc is the value, the centre repeats it in numbers. */
export function Gauge({
  value,
  color,
  kind,
  label,
  detail,
}: {
  value: number;
  color: string;
  /** What the number is: a reservation, a capacity, or live consumption. */
  kind: string;
  label: string;
  detail: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const ring = "radial-gradient(circle closest-side, transparent calc(100% - 8px), black calc(100% - 7px))";
  return (
    <div className="flex flex-col items-center gap-2.5" role="meter" aria-label={label} aria-valuenow={clamped} aria-valuemin={0} aria-valuemax={100}>
      <div className="relative size-24">
        <div
          className="absolute inset-0 rounded-full transition-[background] duration-500"
          style={{
            background: `conic-gradient(${color} 0 ${clamped}%, var(--color-ink-850) 0)`,
            mask: ring,
            WebkitMask: ring,
          }}
        />
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-display text-2xl leading-none font-semibold text-white">{clamped}%</span>
          <span className="text-[9px] text-ink-500">{kind}</span>
        </div>
      </div>
      <div className="flex flex-col gap-0.5 text-center">
        <span className="text-[10px] font-medium text-ink-400 first-letter:uppercase">{label}</span>
        <span className="text-[10px] text-ink-500">{detail}</span>
      </div>
    </div>
  );
}
