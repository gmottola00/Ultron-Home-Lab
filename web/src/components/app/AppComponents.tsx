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
    <ul className="gap-x-8 md:grid md:grid-cols-2">
      {workloads.map((w) => {
        const restarts = podsOf(pods, w).reduce((sum, p) => sum + p.restarts, 0);
        const tone = workloadTone(w);
        const version = w.images.map((img) => shortSha(splitImage(img).tag)).join(", ");
        return (
          <li key={`${w.kind}/${w.name}`} className="min-w-0">
            <button
              type="button"
              onClick={() => onSelect({ kind: "workload", namespace: w.namespace, name: w.name })}
              className="flex min-h-14 w-full items-center gap-3 border-b border-ink-850 py-2 text-left hover:bg-ink-900 active:bg-ink-900"
            >
              <GlowDot tone={tone} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-base leading-5 font-medium text-ink-200">{shortName(w.name, w.namespace)}</span>
                <span className="block truncate font-mono text-[13px] leading-5 text-ink-400" title={w.images.join("\n")}>
                  {version}
                </span>
              </span>
              <span className="shrink-0 text-right text-sm leading-5">
                <span className={`block ${TONE[tone].text}`}>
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
