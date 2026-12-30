import type { ReactNode } from "react";
import { argoTone, STATUS_TONE } from "../components/delivery/status";
import { ActionButton, HudPage, ListRow, ListSkeleton, LiveStamp, RefreshButton } from "../components/hud";
import { ErrorNote, Learn } from "../components/ui/primitives";
import { TONE } from "../components/ui/tone";
import { appNamespace } from "../lib/console/apps";
import { byDelivery, deployable, STAGES, stagesDone, worstOf } from "../lib/console/delivery";
import type { AppDelivery, DeliveryStatus, PullRequestView } from "../lib/console/types";
import { since } from "../lib/format";
import { askJarvis } from "../lib/handoff";
import { DELIVERY_MS, useDelivery } from "../lib/hooks/useDelivery";
import { href } from "../lib/route";

/**
 * From commit to container: where the newest version of each app has got to.
 *
 * Four systems each know one part of a deploy. Apps that still have a step to
 * go come first, with the four steps drawn out; the rest are a line each. The
 * tags behind it are on the app's own delivery tab.
 */
export function Delivery() {
  const { data, error, loading, refresh, refreshing } = useDelivery();

  const tracked = [...(data?.apps ?? [])].filter((a) => a.components.length > 0).sort(byDelivery);
  const moving = tracked.filter((a) => worstOf(a) !== "in-sync");
  const settled = tracked.filter((a) => worstOf(a) === "in-sync");
  const others = (data?.apps ?? []).filter((a) => a.components.length === 0);

  return (
    <HudPage
      title="Delivery"
      subtitle="Built, tested, in Git, running: where the newest version of each app has got to."
      status={<LiveStamp error={Boolean(error)} every={DELIVERY_MS} at={data?.fetched_at} />}
      actions={<RefreshButton onClick={refresh} refreshing={refreshing} />}
    >
      <Learn topic="gitops" />
      {loading && <ListSkeleton rows={8} label="Loading the deploys" />}
      <ErrorNote errors={error} />

      {data && (
        <>
          {moving.length > 0 && (
            <ul className="grid gap-2 md:grid-cols-2 md:gap-4 xl:grid-cols-3">
              {moving.map((app) => (
                <MovingApp key={app.name} app={app} />
              ))}
            </ul>
          )}
          {data.pull_requests.length > 0 && <PullRequests prs={data.pull_requests} />}
          {settled.length > 0 && (
            <Section title="Up to date">
              {settled.map((app) => (
                <AppRow key={app.name} app={app} line="The newest version is running" />
              ))}
            </Section>
          )}
          {others.length > 0 && (
            <Section title="No image to track">
              {others.map((app) => (
                <AppRow key={app.name} app={app} line={app.tracking === "helm" ? "Helm chart" : app.tracking === "manifests" ? "Plain manifests" : "Pins could not be read"} />
              ))}
            </Section>
          )}
          {data.apps.length === 0 && !data.errors.argocd && <p className="text-sm text-ink-400">ArgoCD reports no applications.</p>}
          {Object.keys(data.errors).length > 0 && (
            <details open={Boolean(data.errors.argocd)} className="border-t border-white/6 pt-2">
              <summary className="flex min-h-12 cursor-pointer items-center text-sm text-ink-400">Some answers are missing ({Object.keys(data.errors).length})</summary>
              <ErrorNote errors={data.errors} />
            </details>
          )}
        </>
      )}
    </HudPage>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mb-4 font-display text-2xl leading-8 font-semibold text-white">{title}</h2>
      <div className="grid gap-2 md:grid-cols-2 md:gap-4 xl:grid-cols-3">{children}</div>
    </section>
  );
}

function AppRow({ app, line }: { app: AppDelivery; line: string }) {
  const tone = argoTone(app);
  return (
    <ListRow
      tone={tone}
      name={app.name}
      line={tone === "ok" ? line : `${app.sync}, ${app.health}`}
      aside={app.components.length ? `${app.components.length} image${app.components.length > 1 ? "s" : ""}` : undefined}
      href={href("cluster", "apps", appNamespace(app), "delivery")}
    />
  );
}

const STATE: Record<DeliveryStatus, string> = {
  "in-sync": "Up to date",
  behind: "Behind",
  "rolling-out": "Deploying",
  drifted: "Not what Git says",
  unknown: "Unknown",
};

const deployPrompt = (app: AppDelivery) =>
  `Deploy the newest green build of ${app.name}: ${deployable(app)
    .map((c) => `${c.component} from ${c.git_tag.slice(0, 8) || "(no pin)"} to ${c.newest_green_tag}`)
    .join(", ")}. Open a pull request on the infra repo that changes ${app.path}/kustomization.yaml, then ask me before merging it.`;

function MovingApp({ app }: { app: AppDelivery }) {
  const status = worstOf(app);
  const tone = STATUS_TONE[status];
  // The app is as far as its slowest image.
  const done = Math.min(...app.components.map(stagesDone));
  const behind = Math.max(...app.components.map((c) => c.behind_by));
  const newest = app.components.map((c) => c.newest_at).sort().at(-1);

  return (
    <li className={`flex flex-col gap-4 p-5 md:p-6 ${status === "drifted" ? "panel panel-bad" : status === "behind" ? "panel panel-warn" : "panel"}`}>
      <a href={href("cluster", "apps", appNamespace(app), "delivery")} className="block space-y-4">
        <span className="flex items-baseline gap-3">
          <span className="min-w-0 flex-1 truncate font-display text-2xl leading-8 font-semibold text-white">{app.name}</span>
          <span className={`text-sm ${TONE[tone].text}`}>{status === "behind" && behind ? `${behind} behind` : STATE[status]}</span>
        </span>
        <ol aria-label={`${done} of ${STAGES.length} steps done`} className="flex gap-1">
          {STAGES.map((stage, i) => (
            <li key={stage} className="flex-1 space-y-1.5">
              <span className={`block h-1 rounded-full ${i < done ? "bg-steel-300" : "bg-ink-800"}`} />
              <span className={`block text-sm ${i < done ? "text-ink-300" : "text-ink-500"}`}>{stage}</span>
            </li>
          ))}
        </ol>
        {status === "drifted" || status === "unknown" ? (
          <span className="block text-sm text-ink-400">{app.components.find((c) => c.status === status)?.note}</span>
        ) : (
          newest && <span className="block text-sm text-ink-400">Newest build {since(newest)} ago</span>
        )}
      </a>
      {deployable(app).length > 0 && (
        <ActionButton look="primary" className="mt-auto" onClick={() => askJarvis(deployPrompt(app))}>
          Ask Ultron to deploy it
        </ActionButton>
      )}
    </li>
  );
}

function PullRequests({ prs }: { prs: PullRequestView[] }) {
  return (
    <Section title={prs.length === 1 ? "1 open pull request" : `${prs.length} open pull requests`}>
      {prs.map((pr) => (
        <ListRow key={pr.number} tone="info" name={`#${pr.number}`} line={`${pr.title}${pr.draft ? " (draft)" : ""}`} href={pr.url} external />
      ))}
    </Section>
  );
}
