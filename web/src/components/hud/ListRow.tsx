import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import type { Tone } from "../../lib/console/derive";
import { TONE } from "../ui/tone";
import { GlowDot } from "./marks";

/** One thing per line: a light, a name, what there is to know about it, and a tap to open it. */
export function ListRow({
  tone,
  name,
  line,
  aside,
  href,
  external,
}: {
  tone: Tone;
  name: string;
  line: string;
  aside?: ReactNode;
  href: string;
  /** Opens outside Ultron, in a new tab. */
  external?: boolean;
}) {
  const loud = tone === "bad" || tone === "warn" || tone === "info";
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className="flex min-h-15 items-center gap-3 border-b border-ink-850 py-2 hover:bg-ink-900 active:bg-ink-900 md:px-2"
    >
      <GlowDot tone={tone} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-display text-xl leading-6 font-bold tracking-[0.03em] text-ink-200">{name}</span>
        <span className={`block text-sm leading-5 [overflow-wrap:anywhere] ${loud ? TONE[tone].text : "text-ink-400"}`}>{line}</span>
      </span>
      {aside && <span className="shrink-0 font-mono text-[13px] text-ink-400">{aside}</span>}
      <ChevronRight aria-hidden className="size-4.5 shrink-0 text-ink-500" />
    </a>
  );
}

/** Rows that have not arrived yet, the same height as the ones that will replace them. */
export function ListSkeleton({ rows, label }: { rows: number; label: string }) {
  return (
    <div role="status" aria-label={label}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} aria-hidden className="flex min-h-15 items-center gap-3 border-b border-ink-850">
          <span className="size-[7px] rounded-full bg-ink-800" />
          <span className="flex-1 space-y-2">
            <span className="block h-4 w-32 animate-pulse bg-ink-850 motion-reduce:animate-none" />
            <span className="block h-3 w-20 animate-pulse bg-ink-850 motion-reduce:animate-none" />
          </span>
        </div>
      ))}
    </div>
  );
}
