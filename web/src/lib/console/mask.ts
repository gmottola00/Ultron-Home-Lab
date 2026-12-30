/** What the mask on the status page shows and says, worked out from `/api/status` and its history. */

import { clock } from "../format";
import type { AppHealth, Problem, StatusHistory, StatusHour, StatusView } from "./types";

export const HOURS = 24;
/** The slot of the mouth that is the hour now. */
export const NOW = HOURS - 1;
/** More plates than this would be too small to tap. */
export const MAX_PLATES = 18;
const HOUR_MS = 3_600_000;

export interface Words {
  title: string;
  text: string;
  /** What to act on; without it there is nothing wrong to hand over. */
  problem?: Problem;
  /** The app to open when it is fine. */
  app?: AppHealth;
}

export const platformOf = (status: StatusView | null) => status?.apps?.find((a) => !a.namespace);

/** The apps that get a plate, by name; if there are too many, the ones in trouble keep theirs. */
export function plateApps(status: StatusView | null): AppHealth[] {
  const apps = (status?.apps ?? []).filter((a) => a.namespace);
  if (apps.length <= MAX_PLATES) return apps;
  const kept = new Set([...apps].sort((a, b) => Number(a.state === "ok") - Number(b.state === "ok")).slice(0, MAX_PLATES));
  return apps.filter((a) => kept.has(a));
}

const CENTRE: [number, number][] = [
  [0, 0.36],
  [0, -0.08],
  [0, 0.98],
];
const PAIRS: [number, number][] = [
  [0.25, 0.66],
  [0.7, 0.46],
  [0.52, -0.24],
  [0.26, -0.44],
  [0.4, -0.86],
  [0.5, 0.94],
  [0.66, 0.08],
  [0.6, -0.6],
];

/** Where the plates sit: always symmetric, from the forehead down. */
export function plateSeeds(count: number): [number, number][] {
  const pairs = Math.min(PAIRS.length, Math.floor((count - 1) / 2));
  const centre = CENTRE.slice(0, count - pairs * 2);
  return [...centre, ...PAIRS.slice(0, pairs).flatMap(([x, y]): [number, number][] => [[-x, y], [x, y]])].sort(
    (a, b) => b[1] - a[1] || a[0] - b[0],
  );
}

/** The last 24 clock hours, whatever the stored answer covers: an old one leaves its gap at the end. */
export function lastHours(history: StatusHistory | null, now = Date.now()): StatusHour[] {
  const known = new Map((history?.hours ?? []).map((h) => [Math.floor(Date.parse(h.start) / HOUR_MS), h]));
  const current = Math.floor(now / HOUR_MS);
  return Array.from({ length: HOURS }, (_, i) => {
    const hour = current - NOW + i;
    return known.get(hour) ?? { start: new Date(hour * HOUR_MS).toISOString(), known: false, down: {} };
  });
}

const worstMinutes = (hour: StatusHour) => Math.max(0, ...Object.values(hour.down));

/** Steel at 0, red at 1, unlit at -1 where there is no reading. A few minutes show, a full hour burns. */
export function heat(hours: StatusHour[], status: StatusView | null): number[] {
  return hours.map((hour, i) => {
    if (i === NOW && status?.apps?.some((a) => a.state !== "ok")) return 1;
    const minutes = worstMinutes(hour);
    if (minutes) return 0.45 + (0.55 * minutes) / 60;
    return hour.known || (i === NOW && status?.apps?.length) ? 0 : -1;
  });
}

/** How dark each plate is: now, or in the hour that is picked. */
export function damage(apps: AppHealth[], hour: StatusHour | null): number[] {
  return apps.map((app) => {
    if (!hour) return app.state === "down" ? 1 : app.state === "hurt" ? 0.6 : 0;
    const minutes = hour.down[app.namespace] ?? 0;
    return minutes ? 0.5 + minutes / 120 : 0;
  });
}

const problemOf = (status: StatusView, app: AppHealth) =>
  status.problems.find((p) => p.namespace === app.namespace && p.kind !== "approval");

/** The problem to start from: a broken app's before the worst of the rest. */
export function mainProblem(status: StatusView): Problem | undefined {
  const apps = status.apps ?? [];
  for (const state of ["down", "hurt"]) {
    for (const app of apps.filter((a) => a.state === state && a.namespace)) {
      const problem = problemOf(status, app);
      if (problem) return problem;
    }
  }
  const [first] = status.problems;
  return first?.severity === "bad" ? first : undefined;
}

function list(names: string[]): string {
  if (names.length < 3) return names.join(" and ");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const things = (n: number) => (n === 1 ? "One thing wants" : `${n} things want`);

function wordsNow(status: StatusView | null, failed: boolean): Words {
  if (!status) return failed ? { title: "I can’t reach the lab.", text: "Nothing has answered yet. I keep trying." } : { title: "Looking at the lab", text: "" };
  const problem = mainProblem(status);
  const apps = (status.apps ?? []).filter((a) => a.namespace);
  const waiting = status.problems.length;
  if (!apps.length) {
    return { title: "I can’t see the apps.", text: problem?.title ?? "ArgoCD or the cluster did not answer.", problem };
  }

  const down = apps.filter((a) => a.state === "down");
  const broken = down.length ? down : apps.filter((a) => a.state === "hurt");
  const fine = apps.filter((a) => a.state === "ok").length;
  if (broken.length) {
    const who = broken.length > 2 ? `${broken.length} apps` : list(broken.map((a) => a.name));
    const others = fine === 1 ? "The other app works." : fine ? `The other ${fine} apps work.` : "";
    return {
      title: down.length ? `I lost ${who}.` : `${who} ${broken.length > 1 ? "are" : "is"} not well.`,
      text: [problem && `${problem.title}.`, broken.length > 2 && `${list(broken.map((a) => a.name))}.`, others].filter(Boolean).join(" "),
      problem,
    };
  }
  const all = apps.length === 1 ? "The app works." : `All ${apps.length} apps work.`;
  if (platformOf(status)?.state !== "ok" || problem) {
    return { title: "Something under the apps is wrong.", text: [problem && `${problem.title}.`, all].filter(Boolean).join(" "), problem };
  }
  if (waiting) return { title: "The apps are fine.", text: `${all} ${things(waiting)} a look, further down.` };
  return { title: "All is in order.", text: all };
}

function wordsOfApp(app: AppHealth, status: StatusView): Words {
  const pods = `${app.pods_ready} of ${app.pods} ${app.pods === 1 ? "pod is" : "pods are"} ready.`;
  if (app.state === "ok") {
    if (!app.pods) return { title: `${app.name} is not running.`, text: "It has no pods, and none are missing.", app };
    return { title: `${app.name} is fine.`, text: pods, app };
  }
  const problem = problemOf(status, app);
  return {
    title: app.state === "down" ? `I lost ${app.name}.` : `${app.name} is not well.`,
    text: [problem && `${problem.title}.`, app.pods > 0 && pods].filter(Boolean).join(" "),
    problem,
    app,
  };
}

function wordsOfHour(hour: StatusHour): Words {
  const start = new Date(hour.start);
  const title = `${clock(hour.start).slice(0, 5)}${start.toDateString() === new Date().toDateString() ? "" : " yesterday"}`;
  const down = Object.entries(hour.down).sort((a, b) => b[1] - a[1]);
  if (!hour.known && !down.length) return { title, text: "I have no reading of this hour." };
  if (!down.length) return { title, text: "All was in order." };
  const names = down.length > 3 ? `${list(down.slice(0, 2).map(([n]) => n))} and ${down.length - 2} more` : list(down.map(([n]) => n));
  const minutes = down[0][1];
  const spell = minutes >= 60 ? "the whole hour" : `about ${minutes} minutes`;
  return { title, text: `${names} ${down.length > 1 ? "were" : "was"} missing pods for ${down.length > 1 ? "up to " : ""}${spell}.` };
}

/** Large type should not break a name like `system-design` at its hyphen. */
const whole = (title: string) => title.replace(/(\w)-(?=\w)/g, "$1\u2060-\u2060");

export function words(status: StatusView | null, failed: boolean, app: AppHealth | null, hour: StatusHour | null): Words {
  const said = hour ? wordsOfHour(hour) : app && status ? wordsOfApp(app, status) : wordsNow(status, failed);
  return { ...said, title: whole(said.title) };
}
