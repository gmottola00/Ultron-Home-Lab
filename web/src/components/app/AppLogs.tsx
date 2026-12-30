import { useState } from "react";
import { kubectl } from "../../lib/console/kubectl";
import { podsOf, shortName } from "../../lib/console/derive";
import type { PodDetail, WorkloadSummary } from "../../lib/console/types";
import { href } from "../../lib/route";
import { LogViewer } from "../cluster/LogViewer";
import { LearnCommand } from "../ui/primitives";

/** The backend first: that is the log you open an app for nine times out of ten. */
function defaultComponent(workloads: WorkloadSummary[]): string {
  return (workloads.find((w) => /backend|api|server/.test(w.name)) ?? workloads[0])?.name ?? "";
}

/**
 * Logs of one component at a time, every replica merged, probe noise dropped.
 * The component is part of the URL, so a link can open a specific one.
 */
export function AppLogs({
  namespace,
  workloads,
  pods,
  initial,
}: {
  namespace: string;
  workloads: WorkloadSummary[];
  pods: PodDetail[];
  /** From the URL (`#cluster/apps/tickup/logs/tickup-web`), e.g. a status link to a failing pod's workload. */
  initial?: string;
}) {
  const [component, setComponent] = useState(() =>
    initial && workloads.some((w) => w.name === initial) ? initial : defaultComponent(workloads),
  );
  const [full, setFull] = useState(false);
  const workload = workloads.find((w) => w.name === component) ?? workloads[0];
  const sample = podsOf(pods, workload)[0];
  const containers = sample?.containers.map((c) => c.name) ?? [];

  return (
    <section
      className={`flex flex-col ${
        full
          ? "bg-ink-900 fixed inset-0 z-40 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]"
          : "panel overflow-hidden h-[52dvh] min-h-[18rem] md:h-[calc(100dvh-18rem)] md:min-h-[28rem]"
      }`}
    >
      <div className="flex shrink-0 items-center border-b border-white/6">
        <h2 className="flex-1 pl-4 font-display text-xl font-semibold text-white sm:pl-6">{full ? shortName(workload.name, namespace) : "Live logs"}</h2>
        <button type="button" onClick={() => setFull((f) => !f)} className="min-h-12 px-4 text-sm font-medium text-ink-300 hover:text-white">
          {full ? "Close" : "Full screen"}
        </button>
      </div>
      {workloads.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto border-b border-white/6 px-4 py-2 [scrollbar-width:none] sm:flex-wrap sm:px-5">
          {workloads.map((w) => (
            <button
              key={w.name}
              type="button"
              onClick={() => {
                setComponent(w.name);
                window.history.replaceState(null, "", href("cluster", "apps", namespace, "logs", w.name));
              }}
              className={`min-h-10 shrink-0 rounded-full px-4 text-sm whitespace-nowrap md:min-h-8 ${
                w.name === workload.name ? "bg-white/10 text-white" : "text-ink-500 hover:text-ink-200"
              }`}
            >
              {shortName(w.name, namespace)}
            </button>
          ))}
        </div>
      )}
      <div className="px-4 sm:px-5">
        <LearnCommand command={kubectl.appLogs(namespace, workload.selector, containers.length > 1 ? containers[0] : undefined)} />
      </div>
      <div className="min-h-0 flex-1">
        <LogViewer
          // A new component, or containers appearing once pods load, starts a fresh viewer.
          key={`${workload.name}:${containers.join(",")}`}
          compact={!full}
          source={{ kind: "workload", namespace, workload: workload.name, containers }}
        />
      </div>
    </section>
  );
}
