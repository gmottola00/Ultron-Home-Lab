/**
 * A project as a wire. `u` runs along it, 0 at the live version and up into
 * what is not live yet; `v` goes across. The list lays wires flat, a project's
 * page stands its own up.
 */

import { type Metal, mix, polyline } from "./metal";

export interface WireModel {
  /** Oldest first. */
  commits: { id: string; merged: boolean }[];
  tasks: { id: string; mark: "hot" | "run" | "plain"; base: number }[];
  /** Index of the live commit, or -1. */
  live: number;
}

export interface Spot {
  u: number;
  v: number;
}

const FLAT_V = [-13, 13, -22, 22];
const STANDING_V = [-36, 36, 62, -60];

/** The commit the picture is built around: the live one, or the newest where nothing is live. */
export const centre = (m: WireModel) => (m.live < 0 ? m.commits.length - 1 : m.live);

/** Where everything sits when the wire lies flat. */
export function flat(m: WireModel, scale: number): Record<string, Spot> {
  const middle = centre(m);
  const back = m.live < 0 ? -34 * scale : 0;
  const out: Record<string, Spot> = {};
  m.commits.forEach((c, i) => {
    const k = i - middle;
    // Uneven spacing in the past, so that it reads as history and not as a ruler.
    out[c.id] = { u: back + (k > 0 ? k * 20 : k * 24 - (k < 0 ? (i * 37) % 13 : 0)) * scale, v: 0 };
  });
  const tip = m.commits.length ? out[m.commits[m.commits.length - 1].id].u : back;
  m.tasks.forEach((t, i) => (out[t.id] = { u: tip + (46 + i * 16) * scale, v: FLAT_V[i % 4] }));
  return out;
}

export interface Row {
  id: string;
  kind: "task" | "commit" | "nowhere";
  /** Commit index, for commits. */
  index: number;
  y: number;
}

/** How many versions older than the live one are within reach. */
export const PAST = 3;

/** The rows of a standing wire, newest on top, stretched to fill `room` when they are few. */
export function rowsOf(m: WireModel, room: number): { rows: Row[]; height: number } {
  const middle = centre(m);
  const list: (Omit<Row, "y"> & { h: number })[] = [...m.tasks].reverse().map((t) => ({ id: t.id, kind: "task", index: -1, h: 80 }));
  if (m.live < 0) list.push({ id: "nowhere", kind: "nowhere", index: -1, h: 88 });
  for (let i = m.commits.length - 1; i >= Math.max(0, middle - PAST); i--)
    list.push({ id: m.commits[i].id, kind: "commit", index: i, h: i === m.live ? 88 : 64 });
  const total = list.reduce((sum, r) => sum + r.h, 0);
  const stretch = Math.min(1.35, Math.max(1, room / Math.max(1, total)));
  let y = 8;
  const rows = list.map(({ h, ...row }) => {
    const at = y + (h * stretch) / 2;
    y += h * stretch;
    return { ...row, y: at };
  });
  return { rows, height: y + 16 };
}

/** Where everything sits when the wire stands: beside its row, or below the last one. */
export function standing(m: WireModel, rows: Row[]): { spots: Record<string, Spot>; liveY: number } {
  const y = new Map(rows.map((r) => [r.id, r.y]));
  const middle = centre(m);
  const liveY = (m.commits.length && y.get(m.commits[middle].id)) || rows[rows.length - 1]?.y || 0;
  const spots: Record<string, Spot> = {};
  m.commits.forEach((c, i) => {
    const row = y.get(c.id);
    spots[c.id] = { u: row === undefined ? -(middle - i) * 64 - 32 : liveY - row, v: 0 };
  });
  m.tasks.forEach((t, i) => (spots[t.id] = { u: liveY - (y.get(t.id) ?? 0), v: STANDING_V[i % 4] }));
  return { spots, liveY };
}

export interface WireLook {
  spot: (id: string) => Spot;
  /** Radius of the trunk. */
  r: number;
  /** How gently a branch leaves it. */
  bend: number;
  /** Where the trunk begins, far in the past. */
  from: number;
  /** Side of the loops that mark a merged pull request. */
  side: number;
  /** A collar on the live version, where there is no eye to mark it. */
  collar: boolean;
  /** A stretch of trunk the light runs along. */
  span?: [number, number] | null;
  /** 0 to 1 per task: growing out of the trunk, and coming back into it. */
  grown?: (id: string) => number;
  merging?: (id: string) => number;
}

export function drawWire(metal: Metal, m: WireModel, at: (u: number, v: number) => [number, number], look: WireLook) {
  const { spot, r, bend } = look;
  if (!m.commits.length) return;
  const along = (u0: number, u1: number, v = 0) => polyline([at(u0, v), at(u1, v)]);
  const ring = (u: number, width: number, radius: number, v = 0) => metal.tube(along(u - width / 2, u + width / 2, v), radius, { cap: "butt" });
  const branch = (u0: number, u1: number, v: number, back: number) => {
    const c = Math.min(bend, (u1 - u0) / 2.05);
    const path = new Path2D();
    path.moveTo(...at(u0, 0));
    path.bezierCurveTo(...at(u0 + c * 0.6, 0), ...at(u0 + c * 0.4, v), ...at(u0 + c, v));
    if (back <= 0) path.lineTo(...at(u1, v));
    else {
      const end = v * (1 - back);
      path.lineTo(...at(u1 - c, v));
      path.bezierCurveTo(...at(u1 - c * 0.4, v), ...at(u1 - c * 0.6, end), ...at(u1, end));
    }
    return path;
  };

  m.commits.forEach((c, i) => {
    if (!i || !c.merged) return;
    const u0 = spot(m.commits[i - 1].id).u;
    const u1 = spot(c.id).u;
    if (u1 - u0 > 4) metal.tube(branch(u0, u1, look.side, 1), r * 0.42);
  });

  const last = m.commits.length - 1;
  for (const task of m.tasks) {
    const end = spot(task.id);
    // An old branch would run under everything since: it leaves the trunk where it can still be seen.
    const u0 = spot(m.commits[Math.max(0, last - 2, Math.min(last, task.base))].id).u;
    const u1 = mix(u0 + bend * 0.6, end.u, look.grown?.(task.id) ?? 1);
    const back = look.merging?.(task.id) ?? 0;
    metal.tube(branch(u0, u1, end.v, back), r * 0.55);
    if (back > 0) continue;
    if (task.mark === "plain") metal.ball(...at(u1, end.v), r * 0.72);
    else {
      const lit = task.mark === "hot" ? { hot: 1 } : { run: 1 };
      metal.tube(along(Math.max(u0 + bend, u1 - bend * 1.2), u1, end.v), r * 0.56, lit);
      if (task.mark === "hot") ring(u1 - bend * 1.1, r * 0.7, r * 0.85, end.v);
      metal.ball(...at(u1, end.v), r * 0.76, lit);
    }
  }

  const tip = spot(m.commits[last].id).u;
  metal.tube(along(Math.min(look.from, tip - 40), tip + r * 1.6), r);
  if (look.span) metal.tube(along(Math.min(...look.span), Math.max(...look.span)), r * 1.02, { run: 1 });
  for (const c of m.commits) ring(spot(c.id).u, r * 1.1, r * 1.42);
  ring(tip + r * 1.7, r * 0.5, r * 1.25);
  if (look.collar && m.live >= 0) ring(spot(m.commits[m.live].id).u, r * 2.2, r * 1.9);
}
