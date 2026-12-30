import { useEffect, useState, type ReactNode } from "react";
import { since } from "../../lib/format";
import { GlowDot } from "./marks";

/**
 * A console page: a title with how fresh the page is under it, and the page's
 * actions on the right. The body scrolls; `overlay` (drawers, dialogs) and
 * `footer` (a phone's action bar) sit outside the scroll so they stay put.
 */
export function HudPage({
  title,
  subtitle,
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
        <div className="mx-auto max-w-[76rem] space-y-6 px-5 pt-[var(--page-top,max(env(safe-area-inset-top),1.25rem))] pb-6 sm:px-8 md:space-y-8 md:pt-10 md:pb-[max(env(safe-area-inset-bottom),1.5rem)]">
          <header className="flex items-center gap-3 md:gap-4">
            {back}
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-[2rem] leading-10 font-semibold tracking-[-0.01em] text-balance [overflow-wrap:anywhere] text-white md:text-5xl md:leading-14 md:tracking-[-0.02em]">
                {title}
              </h1>
              {status && <div className="text-sm text-ink-400">{status}</div>}
              {subtitle && <div className="hidden text-base text-pretty text-ink-400 md:block">{subtitle}</div>}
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
