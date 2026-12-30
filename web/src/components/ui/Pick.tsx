import type { ReactNode } from "react";

/** One choice among some, a thumb high: a radio, or a checkbox with `many`. */
export function Pick({ on, many = false, title, line, onPick }: { on: boolean; many?: boolean; title: ReactNode; line?: ReactNode; onPick: () => void }) {
  return (
    <button
      type="button"
      role={many ? "checkbox" : "radio"}
      aria-checked={on}
      onClick={onPick}
      className="flex min-h-16 w-full items-center gap-4 border-t border-white/8 py-2 text-left transition-transform first:border-0 active:scale-[0.98]"
    >
      <span
        aria-hidden
        className={`size-6 shrink-0 bg-ink-950 ${many ? "rounded-lg" : "rounded-full"} ${on ? "inset-ring-[7px] inset-ring-steel-300" : "inset-ring-2 inset-ring-ink-600"}`}
      />
      <span className="min-w-0 flex-1">
        <span className="block text-base leading-6 font-medium [overflow-wrap:anywhere] text-white">{title}</span>
        {line && <span className="block text-sm leading-5 text-ink-400">{line}</span>}
      </span>
    </button>
  );
}
