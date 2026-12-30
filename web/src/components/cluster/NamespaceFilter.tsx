import type { NamespaceSummary } from "../../lib/console/types";

/**
 * Namespace chips that double as a filter — the `-n` flag, clickable. The
 * count next to each name shows ready/total, so a namespace with a
 * broken pod stands out before you open it.
 */
export function NamespaceFilter({
  namespaces,
  value,
  onChange,
}: {
  namespaces: NamespaceSummary[];
  value: string;
  onChange: (namespace: string) => void;
}) {
  const ready = namespaces.reduce((sum, ns) => sum + ns.pods_ready, 0);
  const total = namespaces.reduce((sum, ns) => sum + ns.pods_total, 0);

  const chip = (name: string, label: string, podsReady: number, podsTotal: number, showCount: boolean) => {
    const active = value === name;
    const degraded = podsReady < podsTotal;
    return (
      <button
        key={name}
        type="button"
        aria-pressed={active}
        onClick={() => onChange(name)}
        className={`flex min-h-10 shrink-0 items-center rounded-full px-4 text-sm transition-colors whitespace-nowrap ${
          active
            ? "bg-white/10 text-white"
            : "bg-ink-900 text-ink-400 hover:text-ink-200"
        }`}
      >
        <span className="flex items-baseline gap-1.5">
          {label}
          {showCount && podsTotal > 0 && (
            <span className={`text-[10px] ${degraded ? "text-amber-300" : "text-ink-500"}`}>
              {podsReady}/{podsTotal}
            </span>
          )}
        </span>
      </button>
    );
  };

  return (
    <>
      {/* Twenty namespaces as chips would push the list off a phone's screen. */}
      <select
        aria-label="Namespace"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-12 w-full rounded-full border-r-16 border-transparent bg-ink-900 px-5 text-base text-ink-200 md:hidden"
      >
        <option value="all">All namespaces</option>
        {namespaces.map((ns) => (
          <option key={ns.name} value={ns.name}>
            {ns.name}
            {ns.pods_total > 0 && ` (${ns.pods_ready}/${ns.pods_total})`}
          </option>
        ))}
      </select>
      <div className="hidden min-w-0 flex-wrap gap-2 md:flex">
        {chip("all", "All namespaces", ready, total, false)}
        {namespaces.map((ns) => chip(ns.name, ns.name, ns.pods_ready, ns.pods_total, true))}
      </div>
    </>
  );
}
