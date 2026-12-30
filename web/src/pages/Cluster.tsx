import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { NamespaceFilter } from "../components/cluster/NamespaceFilter";
import { NamespaceEvents, NamespaceNetwork } from "../components/cluster/NamespacePanels";
import { NodeCard } from "../components/cluster/NodeCard";
import { PodDrawer } from "../components/cluster/PodDrawer";
import { PodTable } from "../components/cluster/PodTable";
import { Spine } from "../components/cluster/Spine";
import { refOpener, type Selection } from "../components/cluster/selection";
import { WorkloadDrawer } from "../components/cluster/WorkloadDrawer";
import { WorkloadTable } from "../components/cluster/WorkloadTable";
import { ChipTabs, HudPage, HudPanel, LiveStamp, RefreshButton } from "../components/hud";
import { ErrorNote, Learn, LearnCommand, Loading } from "../components/ui/primitives";
import { consoleApi } from "../lib/console/api";
import { podHealthy } from "../lib/console/derive";
import { kubectl } from "../lib/console/kubectl";
import { usePolling } from "../lib/hooks/usePolling";
import { href, navigate } from "../lib/route";

const SECTIONS = ["pods", "workloads", "network", "nodes", "events"] as const;
type Section = (typeof SECTIONS)[number];

const SNAPSHOT_MS = 10_000;

/**
 * What runs in the lab, read directly — no model in the loop.
 *
 * The apps come first, as Ultron's spine: that is what you open the cluster for.
 * The Kubernetes objects behind them (pods, workloads, network, nodes, events)
 * are one tap away and part of the URL (`#cluster/pods`).
 */
export function Cluster({ tab, app }: { tab?: string; app?: string }) {
  const section = SECTIONS.find((s) => s === tab);
  if (!section) return <Spine selected={app} />;

  return (
    <HudPage
      title={section[0].toUpperCase() + section.slice(1)}
      subtitle="Every number here is one kubectl command away."
      back={
        <a
          href={href("cluster")}
          aria-label="Back to the cluster"
          className="-ml-3 grid size-12 shrink-0 place-items-center rounded-full text-ink-300 hover:bg-white/6 hover:text-white"
        >
          <ChevronLeft className="size-5" />
        </a>
      }
    >
      <ChipTabs
        value={section}
        onChange={(next) => navigate("cluster", next)}
        tabs={SECTIONS.map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1) }))}
      />
      <InventoryView section={section} />
    </HudPage>
  );
}

/** The kubectl-get half: one `/snapshot` poll feeds every table, drawers open on top. */
function InventoryView({ section }: { section: Section }) {
  const [namespace, setNamespace] = useState("all");
  const [selection, setSelection] = useState<Selection>(null);
  const [problemsOnly, setProblemsOnly] = useState(false);

  const snapshot = usePolling(consoleApi.snapshot, SNAPSHOT_MS, null, { cache: "snapshot", memoryOnly: true });
  const data = snapshot.data;
  const scoped = section !== "nodes";
  const inScope = <T extends { namespace: string }>(items: T[]) =>
    namespace === "all" ? items : items.filter((item) => item.namespace === namespace);

  const allPods = data ? inScope(data.pods) : [];
  const pods = problemsOnly ? allPods.filter((p) => !podHealthy(p) || p.restarts > 0) : allPods;
  const workloads = data ? inScope(data.workloads) : [];

  return (
    <div className="space-y-4">
      <div className="flex min-h-12 items-center gap-3">
        <span className="flex-1">
          <LiveStamp error={Boolean(snapshot.error)} every={SNAPSHOT_MS} at={data?.fetched_at} />
        </span>
        <RefreshButton onClick={snapshot.refresh} refreshing={snapshot.refreshing} />
      </div>
      {data && scoped && <NamespaceFilter namespaces={data.namespaces} value={namespace} onChange={setNamespace} />}
      <LearnCommand command={kubectl.section(section, namespace)} />

      {snapshot.loading && <Loading label="asking the API server…" />}
      <ErrorNote errors={snapshot.error} />
      {data && <ErrorNote errors={data.errors} />}

      {data && section === "nodes" && (
        <div className="space-y-4">
          <Learn topic="node" />
          {data.nodes.map((node, index) => (
            <NodeCard key={node.name} node={node} usage={data.metrics.nodes.find((n) => n.name === node.name)} index={index} total={data.nodes.length} />
          ))}
          {!data.metrics.available && (
            <HudPanel title="live usage" note="metrics.k8s.io" topic="metrics">
              <p className="text-xs text-ink-400">
                Not available: <span className="font-mono text-amber-300">{data.metrics.reason}</span>. The gauges above are requests —
                reservations — not consumption.
              </p>
            </HudPanel>
          )}
        </div>
      )}

      {data && section === "workloads" && (
        <HudPanel title="Workloads" note="deploy · sts · ds" topic="deployment" flush>
          <WorkloadTable workloads={workloads} onSelect={setSelection} />
        </HudPanel>
      )}

      {data && section === "pods" && (
        <HudPanel
          title="Pods"
          topic="pod"
          actions={
            <label className="flex items-center gap-1.5 font-mono text-[10px] text-ink-500">
              <input type="checkbox" checked={problemsOnly} onChange={(e) => setProblemsOnly(e.target.checked)} />
              problems only
            </label>
          }
          flush
        >
          <PodTable pods={pods} onSelect={setSelection} showNamespace={namespace === "all"} />
        </HudPanel>
      )}

      {data && section === "network" && <NamespaceNetwork namespace={namespace} pods={data.pods} onSelect={setSelection} />}
      {section === "events" && <NamespaceEvents namespace={namespace} onObject={refOpener(setSelection)} />}

      {selection?.kind === "pod" && (
        <PodDrawer namespace={selection.namespace} name={selection.name} workloads={data?.workloads ?? []} onSelect={setSelection} />
      )}
      {selection?.kind === "workload" && <WorkloadDrawer namespace={selection.namespace} name={selection.name} onSelect={setSelection} />}
    </div>
  );
}
