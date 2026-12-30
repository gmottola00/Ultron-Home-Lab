import { Search, X } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/api";
import { consoleApi } from "../../lib/console/api";
import { byUrgency, clusterEntries, ollamaEntry } from "../../lib/console/apps";
import { DELIVERY_MS, useDelivery } from "../../lib/hooks/useDelivery";
import { usePolling } from "../../lib/hooks/usePolling";
import { href } from "../../lib/route";
import { ListRow, ListSkeleton, LiveStamp, RefreshButton } from "../hud";
import { ErrorNote } from "../ui/primitives";

const NETWORK_MS = 30_000;
const MODELS_MS = 60_000;

/**
 * Everything that runs in the lab, one line each, what needs a look first.
 *
 * A row joins the ingresses with ArgoCD and the image tags, so nothing is drawn
 * until both have answered: half an answer used to show healthy apps as
 * untracked and push the page around when the rest came in. From the second
 * visit on, the last list is there at once.
 */
export function AppList({ show }: { show: "apps" | "platform" }) {
  const network = usePolling(() => consoleApi.network(), NETWORK_MS, null, { cache: "network" });
  const delivery = useDelivery();
  const models = usePolling(api.models, MODELS_MS, null, { cache: "models" });
  const [query, setQuery] = useState<string | null>(null);

  const polls = [network, delivery, models];
  const errors: Record<string, string> = {};
  if (network.error) errors.network = network.error;
  if (delivery.error) errors.delivery = delivery.error;
  if (delivery.data?.errors.argocd) errors.argocd = delivery.data.errors.argocd;

  // With delivery down the ingresses still say what exists.
  const ready = network.data !== null && (delivery.data !== null || delivery.error !== null);
  const entries = ready ? clusterEntries(network.data!, delivery.data?.apps ?? []) : [];
  const gpu = models.data?.gpu;
  const mine = entries.filter((e) => (show === "apps" ? e.kind === "app" : e.kind !== "app")).sort(byUrgency);
  // Last, wherever its light stands: it answers on its own time and must not move the others.
  if (show === "platform" && ready && gpu) mine.push(ollamaEntry(gpu));
  const shown = query ? mine.filter((e) => e.name.includes(query.trim().toLowerCase())) : mine;

  return (
    <div className="space-y-2">
      <div className="flex min-h-12 items-center gap-2">
        {query === null ? (
          <span className="flex-1">
            <LiveStamp error={Object.keys(errors).length > 0} every={DELIVERY_MS} at={delivery.data?.fetched_at} />
          </span>
        ) : (
          <input
            autoFocus
            type="search"
            aria-label="Find an app"
            placeholder="Find an app"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="h-12 min-w-0 flex-1 border border-ink-800 bg-ink-900 px-3.5 text-base outline-none placeholder:text-ink-500 focus:border-ultron-600 md:h-9 md:text-sm"
          />
        )}
        <button
          type="button"
          aria-label={query === null ? "Find an app" : "Close search"}
          onClick={() => setQuery(query === null ? "" : null)}
          className="grid size-12 shrink-0 place-items-center border border-ink-800 bg-ink-900 text-ink-200 hover:border-ink-700 md:size-9"
        >
          {query === null ? <Search className="size-5 md:size-4" /> : <X className="size-5 md:size-4" />}
        </button>
        <RefreshButton onClick={() => polls.forEach((p) => p.refresh())} refreshing={network.refreshing || delivery.refreshing} />
      </div>

      <ErrorNote errors={Object.keys(errors).length ? errors : null} />

      {!ready && !network.error && <ListSkeleton rows={show === "apps" ? 10 : 8} label="Loading the apps" />}
      {ready && shown.length === 0 && <p className="py-4 text-sm text-ink-400">{query ? `Nothing called "${query}".` : "Nothing here yet."}</p>}
      <ul className="gap-x-8 md:grid md:grid-cols-2 xl:grid-cols-3">
        {shown.map((entry) => (
          <li key={`${entry.name}:${entry.host}`} className="min-w-0">
            <ListRow
              tone={entry.tone}
              name={entry.name}
              line={entry.line}
              aside={
                entry.pods.desired ? `${entry.pods.ready < entry.pods.desired ? `${entry.pods.ready}/` : ""}${entry.pods.desired} pod${entry.pods.desired > 1 ? "s" : ""}` : show === "platform" ? entry.kind : undefined
              }
              href={entry.kind === "local llm" ? "#settings" : href("cluster", "apps", entry.name)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
