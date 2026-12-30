/** What the cluster page shows and says about each app, worked out from `/api/cluster`. */

import { since } from "../format";
import type { Entry } from "./apps";
import type { Tone } from "./derive";
import { plural } from "./projects";
import type { ClusterView, SpineApp, SpinePod } from "./types";

export type Measure = "memory" | "cpu";

/** What the namespaces that are not apps are there for. */
const ROLE: Record<string, string> = {
  argocd: "Deploys what Git says",
  "cnpg-system": "Runs Postgres",
  databases: "Postgres for the apps",
  "kube-system": "Kubernetes itself",
  mathesar: "Tables in the browser",
  monitoring: "Metrics and alerts",
  observability: "Metrics and alerts",
  qdrant: "Vector search",
  "sealed-secrets": "Secrets kept in Git",
  tailscale: "Private addresses",
  tsidp: "Sign-in with Tailscale",
};
export const roleOf = (app: SpineApp) => ROLE[app.namespace] ?? "";

const RANK = { down: 0, hurt: 1, ok: 2 };

/** Apps, then what they stand on; in each, what needs a look first, then by name. */
export function inOrder(view: ClusterView | null): { apps: SpineApp[]; platform: SpineApp[] } {
  const sorted = [...(view?.apps ?? [])].sort((a, b) => RANK[a.state] - RANK[b.state] || a.name.localeCompare(b.name));
  return { apps: sorted.filter((a) => !a.platform), platform: sorted.filter((a) => a.platform) };
}

const useOf = (pod: SpinePod, measure: Measure) => (measure === "memory" ? pod.memory_bytes : pod.cpu_milli);

/** null when none of its pods is measured. */
export function total(app: SpineApp, measure: Measure): number | null {
  const known = app.parts.map((p) => useOf(p, measure)).filter((v) => v !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
}

export function amount(value: number | null, measure: Measure): string {
  if (value === null) return "";
  if (measure === "cpu") return value < 10 ? "< 1%" : `${Math.round(value / 10)}%`;
  const mb = value / 1024 ** 2;
  return mb >= 1000 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.max(1, Math.round(mb))} MB`;
}

/** Below these the ribs are not stretched to the edge: a quiet lab should look quiet. */
const FLOOR: Record<Measure, number> = { memory: 256 * 1024 ** 2, cpu: 100 };

/** The largest pod anywhere: the one rib that reaches the edge. */
export function longest(view: ClusterView | null, measure: Measure): number {
  return Math.max(FLOOR[measure], ...(view?.apps ?? []).flatMap((a) => a.parts.map((p) => useOf(p, measure) ?? 0)));
}

/** Share of the longest rib, for the pods that are drawn; 0 leaves an empty socket. */
export function ribs(app: SpineApp, measure: Measure, max: number, count: number): number[] {
  const drawn = [...app.parts].sort((a, b) => Number(b.state === "bad") - Number(a.state === "bad") || (useOf(b, measure) ?? 0) - (useOf(a, measure) ?? 0));
  return drawn.slice(0, count).map((p) => {
    if (p.state === "bad") return 0;
    const value = useOf(p, measure);
    // Not measured: a stub, as short as the least there can be.
    return 0.05 + (0.95 * (value ?? 0)) / max;
  });
}

const starting = (app: SpineApp) => app.parts.some((p) => p.state === "starting");

/** The line under a name. `entry` adds what ArgoCD and the image tags know. */
export function lineOf(app: SpineApp, entry?: Entry): { text: string; tone: Tone } {
  if (app.state === "down") {
    if (!app.pods) return { text: "Missing", tone: "bad" };
    return { text: app.since ? `Offline for ${since(app.since)}` : "Offline", tone: "bad" };
  }
  if (app.state === "hurt") return { text: app.pods_ready < app.pods ? `${app.pods_ready} of ${app.pods} pods ready` : "ArgoCD: degraded", tone: "bad" };
  if (starting(app)) return { text: "Starting", tone: "info" };
  if (entry && (entry.tone === "warn" || entry.tone === "info")) return { text: entry.line, tone: entry.tone };
  if (app.platform) return { text: roleOf(app), tone: "idle" };
  return { text: app.pods ? plural(app.pods, "pod") : "Not running", tone: "idle" };
}

/** One sentence about an app, for its own page. */
export function sentence(app: SpineApp, entry?: Entry): string {
  const role = app.platform && roleOf(app) ? `${roleOf(app)}. ` : "";
  if (app.state !== "ok") {
    const bad = app.parts.find((p) => p.state === "bad");
    const line = lineOf(app).text;
    return `${role}${line}${bad ? `. ${bad.part}: ${bad.reason}` : ""}.`;
  }
  if (!app.pods) return `${role}Nothing runs here, and nothing is missing.`;
  if (starting(app)) return `${role}A pod is starting.`;
  const pods = app.pods === 1 ? "Its pod runs." : app.pods === 2 ? "Both pods run." : `All ${app.pods} pods run.`;
  const note = entry && (entry.tone === "warn" || entry.tone === "info") ? ` ${entry.line}.` : "";
  return `${role}${pods}${note}`;
}

/** The top of the page: what is wrong, or that nothing is, then how full the machine is. */
export function summary(view: ClusterView, measure: Measure): { trouble: string; rest: string } {
  const { apps, platform } = inOrder(view);
  const lost = [...apps, ...platform].filter((a) => a.state === "down");
  const hurt = [...apps, ...platform].filter((a) => a.state === "hurt");
  const names = (list: SpineApp[]) => (list.length > 2 ? `${list.length} apps are` : `${list.map((a) => a.name).join(" and ")} ${list.length > 1 ? "are" : "is"}`);
  const trouble = lost.length ? `${names(lost)} offline.` : hurt.length ? `${names(hurt)} not well.` : "";
  const m = view.machine;
  const used = measure === "memory" ? m.memory_used_bytes : m.cpu_used_milli;
  const all = measure === "memory" ? m.memory_bytes : m.cpu_milli;
  let full = "";
  if (used !== null && all) {
    full = measure === "memory" ? `${(used / 1024 ** 3).toFixed(1)} of ${Math.round(all / 1024 ** 3)} GB in use.` : `Processor ${Math.round((used / all) * 100)}% busy.`;
  }
  // With ArgoCD silent nobody knows which of them are the apps.
  const well = trouble || !apps.length ? "" : view.errors.argocd ? "Everything runs." : apps.length === 1 ? "The app runs." : `All ${apps.length} apps run.`;
  return { trouble, rest: [well, full].filter(Boolean).join(" ") };
}
