import { useEffect, useState, type ReactNode } from "react";
import { since } from "../../lib/format";
import { UltronCore } from "../shell/UltronCore";
import { GlowDot } from "./marks";

/**
 * A console page: a title with how fresh the page is under it, and the page's
 * actions on the right. The body scrolls; `overlay` (drawers, dialogs) and
 * `footer` (a phone's action bar) sit outside the scroll so they stay put.
 */
export function HudPage({
  title,
  subtitle,
  live = false,
  back,
  status,
  actions,
  overlay,
  footer,
  children,
}: {
  title: string;
  /** What the page is for. Left out on a phone, where the room goes to the content. */
  subtitle?: ReactNode;
  /** The core breathes while true: a refresh in flight. */
  live?: boolean;
  /** A link shown before the title, on a page one level down. */
  back?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  overlay?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="relative flex h-full flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-7xl space-y-4 px-4 pt-[var(--page-top,max(env(safe-area-inset-top),1.25rem))] pb-6 sm:px-8 md:space-y-6 md:pt-6 md:pb-[max(env(safe-area-inset-bottom),1.5rem)]">
          <header className="flex items-center gap-3 md:gap-4">
            {back ?? (
              <span className="hidden md:block">
                <UltronCore size={44} live={live} />
              </span>
            )}
            <div className="min-w-0 flex-1">
              <h1 className="glow-red font-display text-[1.75rem] leading-8 font-bold tracking-[0.08em] [overflow-wrap:anywhere] text-ultron-400 uppercase md:text-3xl">
                {title}
              </h1>
              {status && <div className="mt-0.5 text-sm text-ink-400">{status}</div>}
              {subtitle && <div className="mt-1 hidden text-sm text-pretty text-ink-500 md:block">{subtitle}</div>}
            </div>
            {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
          </header>
          {children}
        </div>
      </div>
      {footer}
      {overlay}
    </div>
  );
}

/** `Updated 12s ago`, counting by itself; it says so when the last fetch failed. */
export function LiveStamp({ error = false, every, at }: { error?: boolean; every?: number; at?: string }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(timer);
  }, []);
  const age = at ? `${since(at)} ago` : "";
  return (
    <span className="inline-flex items-center gap-2 text-sm text-ink-400" title={every ? `Refreshes every ${every / 1000} s` : undefined}>
      {error && <GlowDot tone="bad" size="sm" />}
      {error ? `Can't refresh${age ? `, data from ${age}` : ""}` : age ? `Updated ${age}` : every ? `Refreshes every ${every / 1000} s` : ""}
    </span>
  );
}
