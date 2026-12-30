/**
 * What an "app" is to the console: a namespace, joined with its ArgoCD app and
 * the images Delivery says it runs. Namespaces with a Tailscale ingress get its
 * address; the rest (a database, a backend only other apps call) are
 * cluster-only. Shared by the apps grid and the per-app page.
 */

import type { Tone } from "./derive";
import type { AppDelivery, IngressView, NetworkView, ServiceView } from "./types";
import type { GpuState } from "../types";

/** Namespaces that run the lab rather than live in it, and what each one is. Anything else is an app. */
export const PLATFORM: Record<string, string> = {
  argocd: "gitops",
  litellm: "gateway",
  monitoring: "metrics",
  observability: "metrics",
  grafana: "metrics",
  jarvis: "agent",
  databases: "database",
  qdrant: "vector store",
  "cnpg-system": "operator",
};

export interface Entry {
  name: string;
  kind: string;
  host: string;
  /** Empty while the operator has not handed out a tailnet address yet. */
  url: string;
  tone: Tone;
  /** The one thing to know about it. */
  line: string;
  /** Replicas ready and wanted; both 0 when nothing runs there. */
  pods: { ready: number; desired: number };
}

/** `trip-ai.tail9c2f1.ts.net/api → trip-ai-backend:8000` → `["/api", "trip-ai-backend"]`. */
export function parseRule(rule: string): [string, string] {
  const [from, to = ""] = rule.split(" → ");
  const slash = from.indexOf("/");
  return [slash < 0 ? "/" : from.slice(slash), to.split(":")[0]];
}

/** The namespace an ArgoCD app deploys into, falling back to its name. */
export function appNamespace(app: AppDelivery): string {
  return app.namespace || app.name;
}

/** ArgoCD apps whose namespace is `argocd` are app-of-apps, not something that runs. */
const GITOPS_NAMESPACE = "argocd";

/**
 * Every app worth a card: one per Tailscale ingress, then one per namespace that
 * ArgoCD deploys into but no Tailscale ingress exposes.
 */
export function clusterEntries(network: NetworkView, delivery: AppDelivery[]): Entry[] {
  const exposed = ingressEntries(network, delivery);
  const covered = new Set(exposed.map((e) => e.name));
  const internal = new Map<string, AppDelivery[]>();
  for (const app of delivery) {
    const ns = appNamespace(app);
    if (ns === GITOPS_NAMESPACE || covered.has(ns)) continue;
    internal.set(ns, [...(internal.get(ns) ?? []), app]);
  }
  return [...exposed, ...[...internal].map(([ns, apps]) => internalEntry(ns, network, apps))];
}

/** The card for one namespace, exposed or not; undefined when neither an ingress nor an app knows it. */
export function namespaceEntry(namespace: string, network: NetworkView, delivery: AppDelivery[]): Entry | undefined {
  const mine = delivery.filter((a) => appNamespace(a) === namespace || a.name === namespace);
  const exposed = ingressEntries(network, mine).find((e) => e.name === namespace);
  return exposed ?? (mine.length ? internalEntry(namespace, network, mine) : undefined);
}

/** `notify-backend.notify.svc:8000`, the address other pods use. */
function serviceAddress(svc: ServiceView): string {
  const port = svc.ports[0]?.split("→")[0];
  return `${svc.name}.${svc.namespace}.svc${port ? `:${port}` : ""}`;
}

/**
 * What one row says about a namespace: the first of these that is true, worst
 * first. "Behind" comes last of the ambers, since the app itself is fine.
 */
function verdict(services: ServiceView[], apps: AppDelivery[], pods: Entry["pods"]): { tone: Tone; line: string } {
  const silent = services.filter((s) => s.endpoints.length === 0);
  if (services.length && silent.length === services.length) return { tone: "bad", line: "Not answering: no pod is ready" };

  const broken = apps.find((a) => a.health === "Degraded" || a.health === "Missing");
  if (broken) return { tone: "bad", line: `ArgoCD says it is ${broken.health.toLowerCase()}` };
  if (silent.length) return { tone: "warn", line: `${silent.map((s) => s.name).join(", ")} not answering` };
  if (pods.ready < pods.desired) return { tone: "warn", line: `${pods.ready} of ${pods.desired} pods ready` };

  const images = apps.flatMap((a) => a.components);
  if (images.some((c) => c.status === "drifted")) return { tone: "warn", line: "Running a version Git does not pin" };
  if (apps.some((a) => a.health === "Progressing") || images.some((c) => c.status === "rolling-out")) return { tone: "info", line: "Deploying" };
  if (apps.some((a) => a.sync !== "Synced")) return { tone: "warn", line: "Out of sync with Git" };
  if (images.some((c) => c.status === "behind")) return { tone: "warn", line: "New version not deployed yet" };
  return { tone: "ok", line: apps.length ? "Healthy" : "Running, not managed by ArgoCD" };
}

/** Apps that share a namespace report the same pods, so this is one app's count, not a sum. */
function podsOf(apps: AppDelivery[]): Entry["pods"] {
  return { ready: apps[0]?.pods_ready ?? 0, desired: apps[0]?.pods_desired ?? 0 };
}

function internalEntry(namespace: string, network: NetworkView, apps: AppDelivery[]): Entry {
  const services = network.services.filter((s) => s.namespace === namespace && s.cluster_ip && s.cluster_ip !== "None");
  // With no routes to go by, one empty service is not news: a single-instance
  // CNPG cluster always has an empty `-ro`. Only all of them empty is.
  const live = services.filter((s) => s.endpoints.length > 0);
  // The address to show: the read-write one when CNPG offers it, else anything that answers.
  const primary = services.find((s) => s.name.endsWith("-rw") && s.endpoints.length) ?? live[0] ?? services[0];
  const pods = podsOf(apps);

  return {
    name: namespace,
    kind: PLATFORM[namespace] ?? "app",
    host: primary ? serviceAddress(primary) : `namespace ${namespace}`,
    url: "",
    pods,
    ...verdict(live.length ? live : services, apps, pods),
  };
}

/** One entry per Tailscale ingress; ArgoCD state and image pins come from the delivery overview. */
export function ingressEntries(network: NetworkView, delivery: AppDelivery[]): Entry[] {
  return network.ingresses
    .filter((ing) => ing.class_name === "tailscale")
    .map((ing) => ingressEntry(ing, network, delivery.filter((d) => appNamespace(d) === ing.namespace)));
}

function ingressEntry(ing: IngressView, network: NetworkView, apps: AppDelivery[]): Entry {
  const routed = new Set(ing.rules.map((rule) => parseRule(rule)[1]));
  const services = network.services.filter((s) => s.namespace === ing.namespace && routed.has(s.name));
  const pods = podsOf(apps);
  const found = verdict(services, apps, pods);

  return {
    name: ing.namespace,
    kind: PLATFORM[ing.namespace] ?? "app",
    host: ing.address || ing.hosts[0] || ing.name,
    url: ing.address ? `https://${ing.address}` : "",
    pods,
    ...(found.tone === "ok" && !ing.address ? { tone: "idle" as const, line: "No tailnet address yet" } : found),
  };
}

const RANK: Record<Tone, number> = { bad: 0, warn: 1, info: 2, ok: 3, idle: 3 };

/** What needs a look first, then by name: a row only moves when its state does. */
export function byUrgency(a: Entry, b: Entry): number {
  return RANK[a.tone] - RANK[b.tone] || a.name.localeCompare(b.name);
}

export function ollamaEntry(gpu: GpuState): Entry {
  const loaded = gpu.resident.map((r) => r.name);
  return {
    name: "ollama",
    kind: "local llm",
    host: gpu.url.replace(/^https?:\/\//, ""),
    url: gpu.url,
    tone: gpu.up ? "ok" : "idle",
    line: gpu.up ? (loaded.length ? `${loaded.join(", ")} in memory` : "On, no model loaded") : "GPU desktop is off",
    pods: { ready: 0, desired: 0 },
  };
}

/** Namespaces that are plumbing, not something you would open as an app. */
const SYSTEM = new Set(["default", "tailscale", "sealed-secrets", "cert-manager", "metallb-system"]);

/** True when `#apps/<namespace>` is a page worth linking to from a pod or workload. */
export function isAppNamespace(namespace: string): boolean {
  return Boolean(namespace) && !namespace.startsWith("kube-") && !SYSTEM.has(namespace);
}
