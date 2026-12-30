import type { NavItem } from "./Sidebar";
import { UltronCore } from "./UltronCore";

/**
 * The phone's navigation: one tab per section, at the bottom where a
 * thumb reaches, with the agent as the eye in the middle. It sits in the
 * layout flow (not fixed), so the page above it is never covered.
 */
export function TabBar<T extends string>({
  items,
  active,
  onSelect,
  badges = {},
}: {
  items: readonly NavItem<T>[];
  active: T;
  onSelect: (id: T) => void;
  badges?: Partial<Record<T, { count: number; tone: "bad" | "warn" }>>;
}) {
  const index = items.findIndex((item) => item.id === active);

  return (
    <nav
      aria-label="Sections"
      className="vt-tabbar pb-safe relative z-30 shrink-0 bg-ink-900 pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] md:hidden"
    >
      {/* The bar catches the light of the eye it holds. */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(9rem_4rem_at_50%_0,color-mix(in_oklch,var(--color-ultron-500)_26%,transparent),transparent)]"
      />
      <div className="relative grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        <span
          aria-hidden
          className="tab-pill pointer-events-none absolute top-1.5 left-0 flex justify-center"
          style={{
            width: `${100 / items.length}%`,
            transform: `translateX(${Math.max(index, 0) * 100}%)`,
            opacity: index < 0 || active === "jarvis" ? 0 : 1,
          }}
        >
          <span className="h-8 w-14 rounded-full bg-white/10" />
        </span>
        {items.map(({ id, label, icon: Icon }) => {
          const current = id === active;
          const badge = badges[id];
          if (id === "jarvis") {
            return (
              <button
                key={id}
                type="button"
                aria-label={badge ? `Ultron, ${badge.count} waiting for you` : "Ultron"}
                aria-current={current ? "page" : undefined}
                onClick={() => onSelect(id)}
                className="relative flex justify-center transition-transform active:scale-95"
              >
                <span className="absolute -top-4">
                  <UltronCore size={64} />
                  {badge && <Badge {...badge} className="top-0 right-0" />}
                </span>
              </button>
            );
          }
          return (
            <button
              key={id}
              type="button"
              aria-current={current ? "page" : undefined}
              onClick={() => onSelect(id)}
              className={`relative flex min-h-14 flex-col items-center justify-start gap-0.5 pt-1.5 pb-1.5 transition-colors ${
                current ? "text-white" : "text-ink-400"
              }`}
            >
              <span className="relative grid h-8 w-12 place-items-center transition-transform active:scale-90">
                <Icon key={current ? "on" : "off"} className={`size-5 ${current ? "tab-bump" : ""}`} strokeWidth={current ? 2.1 : 1.6} />
                {badge && badge.count > 0 && <Badge {...badge} className="-top-0.5 right-0.5" />}
              </span>
              <span className="text-[13px] leading-4 font-medium capitalize">{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function Badge({ count, tone, className }: { count: number; tone: "bad" | "warn"; className: string }) {
  return (
    <span
      aria-hidden
      className={`absolute grid h-5 min-w-5 place-items-center rounded-full px-1 text-xs leading-none font-semibold ${
        tone === "bad" ? "bg-rose-400" : "bg-amber-400"
      } text-ink-950 ${className}`}
    >
      {count > 9 ? "9+" : count}
    </span>
  );
}
