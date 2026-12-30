import type { ReactNode } from "react";
import { ChevronDown, ChevronLeft } from "lucide-react";
import { useState } from "react";
import { ActionButton, ActionLink, GlowDot, HudPage, LiveStamp, RefreshButton } from "../components/hud";
import { EyeScene } from "../components/shell/EyeScene";
import { AlertList } from "../components/status/AlertList";
import { ErrorNote, Learn } from "../components/ui/primitives";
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
 * "Is everything fine?" — answered by the eye and one number, then by every
 * source that can say no, worst first. The first one is ready to act on.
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
  const [worst, ...rest] = problems;
  const counts = data?.counts;

  return (
    <div className="h-full overflow-x-hidden overflow-y-auto">
      <section className="relative isolate overflow-hidden">
        <EyeScene
          pods={counts?.pods ?? 48}
          unwell={counts?.unhealthy_pods ?? 0}
          // Data we can no longer confirm must not look alive.
          awake={Boolean(data) && !error}
          className="absolute top-[-7.5rem] left-1/2 -z-10 size-[25rem] -translate-x-[36%] md:top-[-15rem] md:right-[4rem] md:left-auto md:size-[50rem] md:translate-x-0"
        />
        {/* Quiet behind the words, and no seam where the scene ends. */}
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[linear-gradient(to_bottom,transparent_10rem,var(--color-ink-950)_21rem)] md:bg-linear-to-r md:from-ink-950/80 md:from-10% md:via-ink-950/20 md:via-40% md:to-transparent"
        />
        <div aria-hidden className="absolute inset-x-0 bottom-0 -z-10 h-48 bg-linear-to-t from-ink-950 to-transparent" />

        <div className="mx-auto max-w-[76rem] px-5 pt-[max(env(safe-area-inset-top),1rem)] pb-6 sm:px-8 md:pt-8 md:pb-16">
          <div className="ml-auto w-fit rounded-full bg-ink-950/50">
            <RefreshButton onClick={refresh} refreshing={refreshing} />
          </div>
          <div className="mt-32 flex flex-col gap-6 md:mt-56 md:flex-row md:items-end md:justify-between md:gap-16">
            <header>
              <Headline count={data ? problems.length : null} failed={Boolean(error)} />
              <p className="mt-2 text-base text-ink-300 md:mt-4 md:text-xl md:leading-8">
                {counts && `${counts.pods - counts.unhealthy_pods} of ${counts.pods} pods are well. `}
                <span className="text-ink-400">
                  <LiveStamp error={Boolean(error)} every={STATUS_MS} at={data?.fetched_at} />
                </span>
              </p>
            </header>
            {worst && (
              <div className="glass glass-front w-full shrink-0 md:w-[28rem]">
                <Worst key={worst.id} problem={worst} />
              </div>
            )}
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[76rem] space-y-10 px-5 pb-10 sm:px-8 md:space-y-16 md:pb-24">
        <ErrorNote errors={data ? null : error} />
        <Learn topic="events" />
        {counts && <Systems counts={counts} />}
        {rest.length > 0 && (
          <section>
            <h2 className="mb-4 font-display text-2xl leading-8 font-semibold text-white md:mb-6 md:text-[2rem] md:leading-10">
              Then these
            </h2>
            <ul className="panel divide-y divide-white/6 overflow-hidden">
              {rest.map((p) => (
                <ProblemRow key={p.id} problem={p} />
              ))}
            </ul>
          </section>
        )}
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

function Headline({ count, failed }: { count: number | null; failed: boolean }) {
  const words =
    "font-display text-5xl leading-14 font-semibold tracking-[-0.02em] text-balance text-white md:text-7xl md:leading-18 md:tracking-[-0.03em]";
  if (count === null) return <h1 className={words}>{failed ? "Can't reach the lab" : "Looking at the lab"}</h1>;
  if (count === 0) return <h1 className={words}>All good</h1>;
  return (
    <h1 className="flex items-end gap-3 font-display font-semibold text-white md:gap-5">
      <span className="text-[6rem] leading-18 tracking-[-0.04em] tabular-nums md:text-[10rem] md:leading-32 md:tracking-[-0.05em]">
        {count}
      </span>
      <span className="text-[2rem] leading-10 tracking-[-0.01em] md:text-5xl md:leading-14">{count === 1 ? "problem" : "problems"}</span>
    </h1>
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

/** The one to start from, in full. */
function Worst({ problem: p }: { problem: Problem }) {
  return (
    <div className="space-y-4 p-5 md:p-8">
      <div>
        <h2 className="font-display text-2xl leading-8 font-semibold [overflow-wrap:anywhere] text-white">{p.title}</h2>
        <p className="mt-1 text-sm text-ink-300">{context(p)}</p>
      </div>
      {p.detail && <p className="line-clamp-3 text-base leading-6 [overflow-wrap:anywhere] text-ink-200">{p.detail}</p>}
      <Actions problem={p} main />
    </div>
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
