import { ChevronRight } from "lucide-react";
import { podsOf, shortName, workloadTone } from "../../lib/console/derive";
import type { PodDetail, WorkloadSummary } from "../../lib/console/types";
import { shortSha, splitImage } from "../../lib/format";
import type { Selection } from "../cluster/selection";
import { GlowDot } from "../hud";
import { TONE } from "../ui/tone";

/** One line per workload: how many replicas are ready, which version, how often it restarted. Opens its drawer. */
export function AppComponents({
  workloads,
  pods,
  onSelect,
}: {
  workloads: WorkloadSummary[];
  pods: PodDetail[];
  onSelect: (s: Selection) => void;
}) {
  if (!workloads.length) return null;
  return (
    <ul className="grid gap-2 md:grid-cols-2 md:gap-4">
      {workloads.map((w) => {
        const restarts = podsOf(pods, w).reduce((sum, p) => sum + p.restarts, 0);
        const tone = workloadTone(w);
        const version = w.images.map((img) => shortSha(splitImage(img).tag)).join(", ");
        return (
          <li key={`${w.kind}/${w.name}`} className="min-w-0">
            <button
              type="button"
              onClick={() => onSelect({ kind: "workload", namespace: w.namespace, name: w.name })}
              className="panel flex min-h-18 w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-ink-850 active:bg-ink-850 md:px-6"
            >
              <GlowDot tone={tone} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base leading-6 font-medium text-white">{shortName(w.name, w.namespace)}</span>
                <span className="block truncate font-mono text-[13px] leading-6 text-ink-400" title={w.images.join("\n")}>
                  {version}
                </span>
              </span>
              <span className="shrink-0 text-right text-sm leading-6">
                <span className={`block ${tone === "ok" ? "text-ink-300" : TONE[tone].text}`}>
                  {w.ready} of {w.desired} ready
                </span>
                {restarts > 0 && (
                  <span className="block text-amber-300">
                    {restarts} restart{restarts > 1 ? "s" : ""}
                  </span>
                )}
              </span>
              <ChevronRight aria-hidden className="size-4.5 shrink-0 text-ink-500" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
