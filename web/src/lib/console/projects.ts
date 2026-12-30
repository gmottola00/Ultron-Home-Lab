/** Projects: the API, and how a project reads in a few words. */

import { send } from "../api";
import { usePolling } from "../hooks/usePolling";
import type { WireModel } from "../wire/scene";
import { get } from "./api";

export type CommitState = "live" | "waiting" | "building" | "failed";
export type PullState = "ready" | "testing" | "failed" | "draft";

export interface ProjectCommit {
  sha: string;
  title: string;
  at: string;
  url: string;
  merged: boolean;
  /** An image of it exists, so the cluster can run it. */
  built: boolean;
  state: CommitState;
}

export interface ProjectPull {
  number: number;
  title: string;
  head: string;
  sha: string;
  base_sha: string;
  url: string;
  updated_at: string;
  state: PullState;
}

export interface PullDetail extends ProjectPull {
  body: string;
  files: { path: string; additions: number; deletions: number }[];
  checks: { name: string; status: string; conclusion: string }[];
}

export interface ProjectEntry {
  repo: string;
  /** The ArgoCD application; empty while there is none. */
  app: string;
  library: boolean;
}

export interface ProjectView extends ProjectEntry {
  full_name: string;
  url: string;
  /** Newest first. */
  commits: ProjectCommit[];
  live_sha: string;
  pulls: ProjectPull[];
  namespace: string;
  health: string;
  pods_ready: number;
  pods_desired: number;
  moving: boolean;
  uses: string[];
}

export interface ProjectsOverview {
  projects: ProjectView[];
  errors: Record<string, string>;
  refreshing: boolean;
  fetched_at: string;
}

export interface ProjectOptions {
  repos: { name: string; private: boolean; pushed_at: string; app: string }[];
  apps: string[];
  errors: Record<string, string>;
}

interface Outcome {
  message: string;
  url: string;
}

const at = (name: string) => `/api/projects/${encodeURIComponent(name)}`;

export const projectsApi = {
  list: (force = false) => get<ProjectsOverview>(`/api/projects${force ? "?refresh=true" : ""}`),
  options: () => get<ProjectOptions>("/api/projects/options"),
  create: (projects: (ProjectEntry & { create_repo?: boolean })[]) => send<ProjectEntry[]>("POST", "/api/projects", projects),
  connect: (name: string, app: string) => send<ProjectEntry>("PATCH", at(name), { app }),
  remove: (name: string) => send<void>("DELETE", at(name)),
  pull: (name: string, number: number) => get<PullDetail>(`${at(name)}/pulls/${number}`),
  merge: (name: string, number: number, sha: string) => send<Outcome>("POST", `${at(name)}/pulls/${number}/merge`, { sha }),
  goLive: (name: string, sha: string) => send<Outcome>("POST", `${at(name)}/live`, { sha }),
};

export const PROJECTS_MS = 30_000;

/** One answer for the list and for each project, so opening one shows at once what the list had. */
export function useProjects(intervalMs = PROJECTS_MS) {
  return usePolling(projectsApi.list, intervalMs, null, {
    cache: "projects",
    again: (d) => (d.refreshing ? 3_000 : null),
  });
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Most rows of open work a wire has room for. */
export const MAX_PULLS = 4;

/** Ready ones first, then as GitHub lists them. */
export const shownPulls = (p: ProjectView) =>
  [...p.pulls].sort((a, b) => Number(b.state === "ready") - Number(a.state === "ready")).slice(0, MAX_PULLS);

export const waitingFor = (p: ProjectView) => p.pulls.filter((q) => q.state === "ready").length;

/** Changes that have an image and do not run. */
export function notLive(p: ProjectView): number {
  const live = p.commits.findIndex((c) => c.sha === p.live_sha);
  return live < 0 ? 0 : p.commits.slice(0, live).filter((c) => c.state === "waiting").length;
}

/** The state of a project in two or three words; `look` when it wants a person. */
export function projectWord(p: ProjectView): { text: string; look: boolean } {
  const say = (text: string, look = false) => ({ text, look });
  const n = notLive(p);
  if (waitingFor(p)) return say("Waits for you", true);
  if (p.app && p.health === "Degraded") return say("App has a problem", true);
  if (p.pulls.some((q) => q.state === "failed")) return say("Tests failed", true);
  if (p.commits[0]?.state === "failed") return say("Build failed", true);
  if (p.moving) return say("Going live");
  if (p.commits[0]?.state === "building") return say("Building");
  if (p.pulls.some((q) => q.state === "testing")) return say("Tests running");
  if (n) return say(`${plural(n, "change")} not live`);
  if (p.pulls.length) return say(plural(p.pulls.length, "draft"));
  if (p.library) return say("Library");
  if (!p.app) return say("No app yet");
  return p.live_sha ? say("All live") : say("Live version unknown");
}

const rank = (p: ProjectView) => {
  const word = projectWord(p);
  if (word.look) return waitingFor(p) ? 0 : 1;
  if (p.pulls.length || p.moving) return 2;
  if (notLive(p) || p.commits[0]?.state === "building") return 3;
  return p.library ? 6 : p.app ? 4 : 5;
};

export const byUrgency = (a: ProjectView, b: ProjectView) => rank(a) - rank(b) || a.repo.localeCompare(b.repo);

export function summary(projects: ProjectView[]): string {
  const waits = projects.reduce((sum, p) => sum + waitingFor(p), 0);
  const behind = projects.filter(notLive).length;
  if (waits) return `${plural(waits, "change")} ${waits === 1 ? "waits" : "wait"} for you.`;
  if (behind) return `${plural(behind, "project")} ${behind === 1 ? "is" : "are"} not fully live.`;
  return "Nothing waits for you.";
}

/** The picture of a project: its branch, what hangs off it, and where the live version is. */
export function wireOf(p: ProjectView): WireModel {
  const commits = [...p.commits].reverse();
  const place = new Map(commits.map((c, i) => [c.sha, i]));
  return {
    commits: commits.map((c) => ({ id: c.sha, merged: c.merged })),
    live: place.get(p.live_sha) ?? -1,
    tasks: shownPulls(p).map((q) => ({
      id: `pr-${q.number}`,
      mark: q.state === "ready" ? "hot" : q.state === "testing" ? "run" : "plain",
      base: place.get(q.base_sha) ?? 0,
    })),
  };
}

/* --- what is handed to the agent, by a button that says so ----------------- */

const where = (p: ProjectView) => (p.app ? ` It runs in the cluster as ${p.app}.` : "");

export const changePrompt = (p: ProjectView, change: string) =>
  `Change the code of ${p.full_name}.${where(p)}\n\n${change}\n\nWork on a new branch and open a pull request on ${p.repo}. Do not merge it.`;

export const NEEDS = [
  { id: "database", name: "Database", line: "Its own, in the shared Postgres", make: "make pg-user" },
  { id: "models", name: "Models", line: "A key for AI models, with a monthly budget", make: "make litellm-key" },
  { id: "notifications", name: "Notifications", line: "Messages from the app to your phone", make: "make notify-token" },
] as const;

const needsText = (needs: string[]) => {
  const picked = NEEDS.filter((n) => needs.includes(n.name));
  return picked.map((n) => `- ${n.name}: ${n.line.toLowerCase()} (${n.make})`).join("\n");
};

export const clusterPrompt = (p: ProjectView, needs: string[]) =>
  `Put ${p.full_name} in the cluster as ${p.repo.toLowerCase()}. Read its Dockerfiles and workflows, and an app in Home-Lab-Infra that looks like it, then open one pull request on Home-Lab-Infra with apps/${p.repo.toLowerCase()} and its Application in bootstrap/apps. If the repository does not publish images to GHCR yet, open a pull request there too.${
    needs.length ? `\n\nIt needs:\n${needsText(needs)}` : ""
  }\n\nYou cannot seal secrets: finish with the exact make commands I have to run in Home-Lab-Infra, in order. Do not merge anything.`;

export const needsPrompt = (p: ProjectView, needs: string[]) =>
  `Connect ${p.app} to these services of the lab, with one pull request on Home-Lab-Infra:\n${needsText(needs)}\n\nLook at how another app in Home-Lab-Infra does it. You cannot seal secrets: finish with the exact make commands I have to run, in order. Do not merge anything.`;
