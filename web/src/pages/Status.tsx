import type { ReactNode } from "react";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { useState } from "react";
import { ActionButton, ActionLink, GlowDot, HudPage, LiveStamp, RefreshButton } from "../components/hud";
import { AlertList } from "../components/status/AlertList";
import { MaskHero } from "../components/status/MaskHero";
import { ErrorNote, Learn } from "../components/ui/primitives";
import { consoleApi } from "../lib/console/api";
import { mainProblem } from "../lib/console/mask";
import type { Problem, ProblemKind, StatusCounts } from "../lib/console/types";
import { since } from "../lib/format";
import { askJarvis } from "../lib/handoff";
import { usePolling } from "../lib/hooks/usePolling";
import { STATUS_MS, useStatus } from "../lib/hooks/useStatus";
import { href } from "../lib/route";

/** The past only grows by a reading every five minutes. */
const HISTORY_MS = 300_000;

const KIND_LABEL: Record<ProblemKind, string> = {
  node: "Node",
  pod: "Pod",
  argo: "ArgoCD",
  alert: "Alert",
  event: "Event",
  gateway: "Models",
  approval: "Approval",
};

/**
 * "Is everything fine?" — answered by Ultron's own face, one plate per app, and
 * a sentence; then by every source that can say no, worst first. The one that
 * matters most is ready to act on.
 *
 * Each problem opens the console view that shows it, and the ones the agent
 * can look into carry "Ask Ultron": it renders the playbook for that problem
 * and opens it as a new chat. Nothing here runs a model by itself.
 */
export function Status({ tab }: { tab?: string }) {
  if (tab === "alerts") return <Alerts />;
  return <Overview />;
}

function Overview() {
  const { data, error, refresh, refreshing } = useStatus();
  const history = usePolling(consoleApi.statusHistory, HISTORY_MS, null, { cache: "status-history" });
  const main = data ? mainProblem(data) : undefined;
  const rest = (data?.problems ?? []).filter((p) => p !== main);
  const counts = data?.counts;

  return (
    <div className="h-full overflow-x-hidden overflow-y-auto">
      <MaskHero
        status={data}
        failed={Boolean(error)}
        history={history.data}
        main={main}
        actions={(p) => <Actions key={p.id} problem={p} main />}
        stamp={<LiveStamp error={Boolean(error)} every={STATUS_MS} at={data?.fetched_at} />}
        refresh={
          <RefreshButton
            onClick={() => {
              refresh();
              history.refresh();
            }}
            refreshing={refreshing}
          />
        }
      />

      <div className="mx-auto max-w-[76rem] space-y-10 px-5 pt-6 pb-10 sm:px-8 md:space-y-16 md:pb-24">
        <ErrorNote errors={data ? null : error} />
        <Learn topic="events" />
        {rest.length > 0 && (
          <section>
            <h2 className="mb-4 font-display text-2xl leading-8 font-semibold text-white md:mb-6 md:text-[2rem] md:leading-10">
              {main ? "Then these" : "Worth a look"}
            </h2>
            <ul className="panel divide-y divide-white/6 overflow-hidden">
              {rest.map((p) => (
                <ProblemRow key={p.id} problem={p} />
              ))}
            </ul>
          </section>
        )}
        {counts && <Systems counts={counts} />}
        {data && Object.keys(data.errors).length > 0 && (
          <div className="space-y-2">
            <p className="text-sm text-ink-400">These sources did not answer, so something may be missing:</p>
            <ErrorNote errors={data.errors} />
          </div>
        )}
      </div>
    </div>
  );
}

function Systems({ counts: c }: { counts: StatusCounts }) {
  const cells: { label: string; value: ReactNode; look?: boolean; to: string }[] = [
    { label: "Nodes", value: `${c.nodes_ready}/${c.nodes}`, look: c.nodes_ready < c.nodes, to: href("cluster", "nodes") },
    { label: "Pods", value: `${c.pods - c.unhealthy_pods}/${c.pods}`, look: c.unhealthy_pods > 0, to: href("cluster", "pods") },
    { label: "ArgoCD", value: `${c.argo_apps - c.argo_unhealthy}/${c.argo_apps}`, look: c.argo_unhealthy > 0, to: href("delivery") },
    { label: "Alerts", value: c.alerts, look: c.alerts > 0, to: href("status", "alerts") },
    ...(c.gpu_up === null ? [] : [{ label: "GPU", value: c.gpu_up ? "On" : "Off", to: href("settings") }]),
  ];
  return (
    <nav
      aria-label="Systems"
      className="grid grid-cols-4 gap-2 md:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] md:gap-4 [&>:nth-child(5)]:col-span-4 md:[&>:nth-child(5)]:col-span-1"
    >
      {cells.map((cell) => (
        <a
          key={cell.label}
          href={cell.to}
          className="panel flex min-h-20 flex-col justify-center px-3 py-3 transition-colors hover:bg-ink-850 active:bg-ink-850 md:px-6 md:py-6"
        >
          <span
            className={`font-display text-2xl leading-8 font-semibold tabular-nums md:text-[2rem] md:leading-10 ${cell.look ? "text-amber-300" : "text-white"}`}
          >
            {cell.value}
          </span>
          <span className="text-sm text-ink-400">{cell.label}</span>
        </a>
      ))}
    </nav>
  );
}

const context = (p: Problem) => [KIND_LABEL[p.kind], p.namespace, p.since && `${since(p.since)} ago`].filter(Boolean).join(" · ");

/** What to do about a problem: hand it to Ultron, or open the view that shows it. */
function Actions({ problem: p, main = false }: { problem: Problem; main?: boolean }) {
  const [preparing, setPreparing] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  async function investigate() {
    setPreparing(true);
    setFailure(null);
    try {
      askJarvis((await consoleApi.statusBrief(p)).prompt);
    } catch (reason: unknown) {
      setFailure(reason instanceof Error ? reason.message : String(reason));
    }
    setPreparing(false);
  }

  return (
    <>
      {failure && <p className="text-sm text-rose-300">{failure}</p>}
      <div className="flex gap-2 *:flex-1 sm:*:flex-none">
        {p.investigable && (
          <ActionButton look={main ? "primary" : "quiet"} onClick={() => void investigate()} disabled={preparing}>
            {preparing ? "Preparing…" : "Ask Ultron"}
          </ActionButton>
        )}
        {p.link && (
          <ActionLink href={p.link}>{p.kind === "approval" ? "Review it" : p.link.includes("/logs") ? "See logs" : "Open"}</ActionLink>
        )}
      </div>
    </>
  );
}

/** Closed, a problem is one tap high. */
function ProblemRow({ problem: p }: { problem: Problem }) {
  const [open, setOpen] = useState(false);
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-18 w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-white/3 md:px-6 md:py-4"
      >
        <GlowDot tone={p.severity} />
        <span className="min-w-0 flex-1">
          <span className="block text-base leading-6 font-medium [overflow-wrap:anywhere] text-white">{p.title}</span>
          <span className="block text-sm text-ink-400">{context(p)}</span>
        </span>
        <ChevronDown aria-hidden className={`size-5 shrink-0 text-ink-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-4 px-4 pb-5 md:pr-6 md:pl-14.5">
          {p.detail && <p className="text-base leading-6 [overflow-wrap:anywhere] text-ink-300">{p.detail}</p>}
          <Actions problem={p} />
        </div>
      )}
    </li>
  );
}

function Alerts() {
  return (
    <HudPage
      title="Alerts"
      back={
        <a
          href={href("status")}
          aria-label="Back to status"
          className="-ml-3 grid size-12 shrink-0 place-items-center rounded-full text-ink-300 hover:bg-white/6 hover:text-white"
        >
          <ChevronLeft className="size-5" />
        </a>
      }
    >
      <AlertList />
    </HudPage>
  );
}
