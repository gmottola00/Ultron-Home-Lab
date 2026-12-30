import type { ReactNode } from "react";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { useState } from "react";
import { ActionButton, ActionLink, GlowDot, HudPage, LiveStamp, RefreshButton } from "../components/hud";
import { UltronCore } from "../components/shell/UltronCore";
import { AlertList } from "../components/status/AlertList";
import { ErrorNote, Learn } from "../components/ui/primitives";
import { TONE } from "../components/ui/tone";
import { consoleApi } from "../lib/console/api";
import type { Problem, ProblemKind, StatusCounts } from "../lib/console/types";
import { since } from "../lib/format";
import { askJarvis } from "../lib/handoff";
import { STATUS_MS, useStatus } from "../lib/hooks/useStatus";
import { href } from "../lib/route";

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
 * "Is everything fine?" — answered by the eye before a word is read, then by
 * every source that can say no, in one list, worst first.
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
  const problems = data?.problems ?? [];
  // Data we can no longer confirm must not glow green.
  const tone = !data || error ? "idle" : problems.some((p) => p.severity === "bad") ? "bad" : problems.length ? "warn" : "ok";
  const headline = !data
    ? error
      ? "Can't reach the lab"
      : "Looking at the lab"
    : problems.length === 0
      ? "All good"
      : problems.length === 1
        ? "1 problem"
        : `${problems.length} problems`;

  return (
    <div className="h-full overflow-y-auto">
      <div className="relative mx-auto flex min-h-full max-w-3xl flex-col gap-6 px-4 pt-[max(env(safe-area-inset-top),1rem)] pb-6">
        <div className="absolute top-[max(env(safe-area-inset-top),1rem)] right-4">
          <RefreshButton onClick={refresh} refreshing={refreshing} />
        </div>
        <header className="flex flex-col items-center gap-4 pt-4 text-center">
          <UltronCore size={136} tone={tone} />
          <div>
            <h1 className="font-display text-4xl leading-10 font-bold text-white">{headline}</h1>
            <p className="mt-1">
              <LiveStamp error={Boolean(error)} every={STATUS_MS} at={data?.fetched_at} />
            </p>
          </div>
        </header>

        <ErrorNote errors={data ? null : error} />
        <Learn topic="events" />
        {problems.length > 0 && (
          <ul className="space-y-3">
            {problems.map((p, index) => (
              <ProblemCard key={p.id} problem={p} first={index === 0} />
            ))}
          </ul>
        )}
        {data && Object.keys(data.errors).length > 0 && (
          <div className="space-y-2">
            <p className="text-sm text-ink-400">These sources did not answer, so something may be missing:</p>
            <ErrorNote errors={data.errors} />
          </div>
        )}

        {data && <Systems counts={data.counts} />}
      </div>
    </div>
  );
}

function Systems({ counts: c }: { counts: StatusCounts }) {
  const cells: { label: string; value: ReactNode; tone: keyof typeof TONE; to: string }[] = [
    { label: "Nodes", value: `${c.nodes_ready}/${c.nodes}`, tone: c.nodes_ready === c.nodes ? "ok" : "bad", to: href("cluster", "nodes") },
    { label: "Pods", value: c.unhealthy_pods ? `${c.pods - c.unhealthy_pods}/${c.pods}` : c.pods, tone: c.unhealthy_pods ? "warn" : "ok", to: href("cluster", "pods") },
    { label: "ArgoCD", value: `${c.argo_apps - c.argo_unhealthy}/${c.argo_apps}`, tone: c.argo_unhealthy ? "warn" : "ok", to: href("delivery") },
    { label: "Alerts", value: c.alerts, tone: c.alerts ? "warn" : "ok", to: href("status", "alerts") },
    ...(c.gpu_up === null ? [] : [{ label: "GPU", value: c.gpu_up ? "On" : "Off", tone: c.gpu_up ? ("ok" as const) : ("idle" as const), to: href("settings") }]),
  ];
  return (
    <nav aria-label="Systems" className="mt-auto flex justify-between gap-2 border-t border-ink-850 pt-3">
      {cells.map((cell) => (
        <a key={cell.label} href={cell.to} className="flex min-h-12 flex-col justify-center">
          <span className={`font-display text-2xl leading-7 font-bold ${TONE[cell.tone].text}`}>{cell.value}</span>
          <span className="text-sm text-ink-400">{cell.label}</span>
        </a>
      ))}
    </nav>
  );
}

/** Closed, a problem is one tap high; the worst one starts open, with what to do about it. */
function ProblemCard({ problem: p, first }: { problem: Problem; first: boolean }) {
  const [open, setOpen] = useState(first);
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
    <li className={p.severity === "bad" ? "hud-alarm" : "hud-caution"}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex min-h-16 w-full items-center gap-3 px-4 py-3 text-left">
        <GlowDot tone={p.severity} pulse={p.severity === "bad"} />
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] leading-6 font-semibold [overflow-wrap:anywhere] text-white">{p.title}</span>
          <span className="block text-sm text-ink-400">
            {[KIND_LABEL[p.kind], p.namespace, p.since && `${since(p.since)} ago`].filter(Boolean).join(" · ")}
          </span>
        </span>
        <ChevronDown aria-hidden className={`size-5 shrink-0 text-ink-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-3 px-4 pb-4">
          {p.detail && <p className="text-sm leading-5 [overflow-wrap:anywhere] text-ink-300">{p.detail}</p>}
          {failure && <p className="text-sm text-rose-300">{failure}</p>}
          <div className="flex gap-2 *:flex-1 sm:*:flex-none">
            {p.investigable && (
              <ActionButton look="primary" onClick={() => void investigate()} disabled={preparing}>
                {preparing ? "Preparing…" : "Ask Ultron"}
              </ActionButton>
            )}
            {p.link && <ActionLink href={p.link}>{p.kind === "approval" ? "Review it" : p.link.includes("/logs") ? "See logs" : "Open"}</ActionLink>}
          </div>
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
        <a href={href("status")} aria-label="Back to status" className="grid size-12 shrink-0 place-items-center border border-ink-800 text-ink-200 hover:border-ink-700 md:size-10">
          <ChevronLeft className="size-5" />
        </a>
      }
    >
      <AlertList />
    </HudPage>
  );
}
