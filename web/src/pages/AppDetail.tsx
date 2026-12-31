import { useState } from "react";
import { AppComponents } from "../components/app/AppComponents";
import { AppLogs } from "../components/app/AppLogs";
import { ResourceMap } from "../components/app/ResourceMap";
import { NamespaceEvents } from "../components/cluster/NamespacePanels";
import { PodDrawer } from "../components/cluster/PodDrawer";
import { PodTable } from "../components/cluster/PodTable";
import { refOpener, type Selection } from "../components/cluster/selection";
import { WorkloadDrawer } from "../components/cluster/WorkloadDrawer";
import { ComponentRow } from "../components/delivery/ComponentRow";
import { ArrowUpRight, ChevronLeft } from "lucide-react";
import { ActionButton, ActionLink, ChipTabs, HudPage, HudPanel, LiveStamp, RefreshButton } from "../components/hud";
import { Empty, ErrorNote, LearnCommand, Loading } from "../components/ui/primitives";
import { TONE } from "../components/ui/tone";
import { consoleApi } from "../lib/console/api";
import { askJarvis } from "../lib/handoff";
import { appNamespace, namespaceEntry } from "../lib/console/apps";
import { podHealthy } from "../lib/console/derive";
import { kubectl } from "../lib/console/kubectl";
import type { AppDelivery } from "../lib/console/types";
import { useDelivery } from "../lib/hooks/useDelivery";
import { usePolling } from "../lib/hooks/usePolling";
import { href, navigate } from "../lib/route";

const TABS = ["logs", "pods", "map", "delivery", "events"] as const;
type AppTab = (typeof TABS)[number];

const PODS_MS = 10_000;
const NETWORK_MS = 60_000;

const checkUp = (name: string) =>
  `Check the app in namespace ${name}: its pods and restarts, the recent logs, what it uses and whether the newest build is deployed. Tell me in a few lines whether anything needs doing.`;

/**
 * One app — a namespace — with its logs one click from the apps grid.
 *
 * Logs are the default tab and follow a whole workload, every replica merged,
 * with kubelet probe noise dropped. Pods, map, delivery and events are the
 * next questions; the tab and the log component are part of the URL.
 */
export function AppDetail({ name, tab: rawTab, component }: { name: string; tab?: string; component?: string }) {
  const tab: AppTab = TABS.includes(rawTab as AppTab) ? (rawTab as AppTab) : "logs";
  const [selection, setSelection] = useState<Selection>(null);

  const workloads = usePolling(() => consoleApi.workloads(name), PODS_MS, name, { cache: `workloads.${name}`, memoryOnly: true });
  const pods = usePolling(() => consoleApi.pods(name), PODS_MS, name, { cache: `pods.${name}`, memoryOnly: true });
  const network = usePolling(() => consoleApi.network(name), NETWORK_MS, name, { cache: `network.${name}`, memoryOnly: true });
  const delivery = useDelivery();

  const apps = delivery.data?.apps ?? [];
  const app = apps.find((a) => a.name === name) ?? apps.find((a) => appNamespace(a) === name);
  const entry = network.data ? namespaceEntry(name, network.data, apps) : undefined;
  const allWorkloads = workloads.data ?? [];
  const allPods = pods.data ?? [];
  const unhealthy = allPods.filter((p) => !podHealthy(p)).length;
  const refreshing = workloads.refreshing || pods.refreshing;

  const actions = (
    <>
      <ActionButton look="primary" onClick={() => askJarvis(checkUp(name))}>
        Ask Ultron
      </ActionButton>
      {entry?.url && (
        <ActionLink href={entry.url} target="_blank" rel="noreferrer">
          Open <ArrowUpRight className="size-4.5" />
        </ActionLink>
      )}
    </>
  );

  return (
    <HudPage
      title={name}
      back={
        <a
          href={href("cluster", "apps", name)}
          aria-label="Back to the app"
          className="-ml-3 grid size-12 shrink-0 place-items-center rounded-full text-ink-300 hover:bg-white/6 hover:text-white"
        >
          <ChevronLeft className="size-5" />
        </a>
      }
      status={
        entry ? (
          <span className={TONE[entry.tone].text}>{entry.line}</span>
        ) : (
          <LiveStamp error={Boolean(workloads.error || pods.error)} every={PODS_MS} />
        )
      }
      subtitle={entry?.host && <span className="font-mono">{entry.host}</span>}
      actions={
        <>
          <span className="hidden gap-2 md:flex">{actions}</span>
          <RefreshButton onClick={() => [workloads, pods, network, delivery].forEach((p) => p.refresh())} refreshing={refreshing} />
        </>
      }
      footer={<div className="flex shrink-0 gap-2 border-t border-white/6 bg-ink-950 px-5 pt-3 pb-7 *:flex-1 md:hidden">{actions}</div>}
      overlay={
        <>
          {selection?.kind === "pod" && (
            <PodDrawer namespace={selection.namespace} name={selection.name} workloads={allWorkloads} onSelect={setSelection} />
          )}
          {selection?.kind === "workload" && (
            <WorkloadDrawer namespace={selection.namespace} name={selection.name} onSelect={setSelection} />
          )}
        </>
      }
    >
      <ErrorNote errors={workloads.error} />

      <AppComponents workloads={allWorkloads} pods={allPods} onSelect={setSelection} />

      <ChipTabs
        value={tab}
        onChange={(next) => navigate("cluster", "apps", name, next)}
        tabs={[
          { id: "logs", label: "Logs" },
          { id: "pods", label: unhealthy ? "Pods ⚠" : "Pods", count: allPods.length },
          { id: "map", label: "Map" },
          { id: "delivery", label: "Delivery" },
          { id: "events", label: "Events" },
        ]}
      />

      {tab === "logs" &&
        (workloads.loading ? (
          <Loading label="finding the workloads…" />
        ) : allWorkloads.length === 0 ? (
          <Empty>No workloads in namespace {name}.</Empty>
        ) : (
          <AppLogs namespace={name} workloads={allWorkloads} pods={allPods} initial={component} />
        ))}

      {tab === "pods" && (
        <HudPanel title="Pods" topic="pod" flush>
          <div className="px-4 sm:px-5">
            <LearnCommand command={kubectl.appPods(name)} />
          </div>
          {pods.loading && <Loading />}
          <ErrorNote errors={pods.error} />
          <PodTable pods={allPods} onSelect={setSelection} showNamespace={false} />
        </HudPanel>
      )}

      {tab === "map" && <ResourceMap namespace={name} workloads={allWorkloads} pods={allPods} onSelect={setSelection} />}

      {tab === "delivery" && (
        <DeliveryPanel name={name} app={app} loading={delivery.loading} error={delivery.error} />
      )}

      {tab === "events" && (
        <NamespaceEvents namespace={name} onObject={refOpener(setSelection)} command={kubectl.appEvents(name)} />
      )}
    </HudPage>
  );
}

function DeliveryPanel({ name, app, loading, error }: { name: string; app?: AppDelivery; loading: boolean; error: string | null }) {
  return (
    <HudPanel title="Delivery" note="built · green · pinned · running" topic="gitops">
      <LearnCommand command={kubectl.appDelivery(name)} />
      {loading && <Loading label="asking ArgoCD, GitHub and GHCR…" />}
      <ErrorNote errors={error} />
      {!loading && !app && <Empty>{name} is not an ArgoCD app.</Empty>}
      {app && app.components.length === 0 && <Empty>{app.note || "No pinned images."}</Empty>}
      {app && (
        <div className="space-y-3">
          {app.components.map((component) => (
            <ComponentRow key={component.image} component={component} path={app.path || `apps/${app.name}`} />
          ))}
        </div>
      )}
    </HudPanel>
  );
}
