import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type ButtonHTMLAttributes } from "react";

/** At least 36px tall below md, so a thumb hits it. */
const BASE = "inline-flex min-h-9 items-center justify-center md:min-h-0 rounded-full text-sm font-medium transition-colors disabled:opacity-50";

/**
 * - `primary`: the page's own action (refresh).
 * - `ghost`: a toggle or a secondary action; `pressed` lights it while on.
 * - `action`: the one that starts something (investigate). Sits in a row.
 */
const VARIANT = {
  primary: "px-4 py-1.5 text-ink-200 inset-ring inset-ring-white/18 hover:bg-white/6",
  ghost: "px-4 py-1.5 text-ink-400 hover:bg-white/6 hover:text-ink-200",
  action: "px-4 py-1 text-ultron-300 inset-ring inset-ring-ultron-500/50 hover:bg-ultron-500/12",
};
const PRESSED = "px-4 py-1.5 bg-white/10 text-white";

export function HudButton({
  variant = "primary",
  pressed,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANT; pressed?: boolean }) {
  const look = pressed ? PRESSED : VARIANT[variant];
  return <button type="button" aria-pressed={pressed} className={`${BASE} ${look} ${className}`} {...props} />;
}

export function RefreshButton({ onClick, refreshing }: { onClick: () => void; refreshing: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={refreshing}
      aria-label="Refresh"
      title="Refresh"
      className="grid size-12 shrink-0 place-items-center rounded-full text-ink-300 transition-colors hover:bg-white/6 hover:text-white"
    >
      <RefreshCw className={`size-5 ${refreshing ? "animate-spin motion-reduce:animate-none" : ""}`} />
    </button>
  );
}

/** The sections of a page, as a row of chips that scrolls sideways when it does not fit. */
export function ChipTabs<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: readonly { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  // Which edges have tabs hidden past them: those fade out, a hint to swipe.
  const [edges, setEdges] = useState({ left: false, right: false });

  useEffect(() => {
    const el = strip.current;
    if (!el) return;
    const update = () =>
      setEdges({ left: el.scrollLeft > 2, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      observer.disconnect();
    };
  }, [tabs.length]);
  const mask =
    edges.left || edges.right
      ? `linear-gradient(to right, ${edges.left ? "transparent, black 1.5rem" : "black"}, ${edges.right ? "black calc(100% - 1.5rem), transparent" : "black"})`
      : undefined;

  // On a phone the strip scrolls sideways: keep the open tab in view, also when
  // a link or a reload lands on one past the edge. Only the strip moves, never the page.
  useEffect(() => {
    const el = strip.current;
    const tab = el?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!el || !tab) return;
    const left = tab.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    if (left < el.scrollLeft || left + tab.offsetWidth > el.scrollLeft + el.clientWidth) {
      el.scrollTo({ left: left - (el.clientWidth - tab.offsetWidth) / 2, behavior: "smooth" });
    }
  }, [value]);

  return (
    <div
      ref={strip}
      role="tablist"
      className="-mx-1 flex min-w-0 max-w-full gap-1 overflow-x-auto [scrollbar-width:none]"
      style={{ maskImage: mask, WebkitMaskImage: mask }}
    >
      {tabs.map((tab) => {
        const active = value === tab.id;
        return (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(tab.id)}
            className={`flex min-h-12 shrink-0 items-center gap-2 rounded-full px-4 text-base whitespace-nowrap transition-colors md:min-h-10 ${
              active ? "bg-white/10 font-medium text-white" : "text-ink-400 hover:text-ink-200"
            }`}
          >
            {tab.label}
            {tab.count !== undefined && <span className="font-mono text-xs text-ink-500">{tab.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
