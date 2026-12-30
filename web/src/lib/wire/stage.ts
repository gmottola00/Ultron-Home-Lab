/**
 * The wire of one project, standing: it grows out of its row in the list, keeps
 * the labels beside it in place, and carries the eye along the trunk.
 *
 * React owns what is said (the labels, the eye's button); this owns where
 * everything is, so that a drag does not re-render the page sixty times a second.
 */

import { clamp, Metal, mix, stillness } from "./metal";
import { drawWire, flat, rowsOf, standing, type Row, type Spot, type WireModel } from "./scene";

/** A wire in the list, in viewport coordinates: where one flies from, and back to. */
export interface FlatPlace {
  x: number;
  y: number;
  scale: number;
  r: number;
}

let place: { name: string; at: FlatPlace } | null = null;
export const leaveFrom = (name: string, at: FlatPlace) => (place = { name, at });

interface Parts {
  /** Positioned; the canvas goes in it. */
  page: HTMLElement;
  /** What scrolls. */
  scroller: HTMLElement;
  stage: HTMLElement;
  labels: HTMLElement;
  eye: HTMLElement;
}

const OPEN_MS = 420;
const CLOSE_MS = 320;
const FRAME_MS = 32;

export class WireStage {
  onChoose: (index: number) => void = () => {};
  /** Commit indexes the eye may rest on. */
  stops: number[] = [];

  private readonly metal: Metal;
  private model: WireModel = { commits: [], tasks: [], live: -1 };
  private rows: Row[] = [];
  private height = 0;
  private target: Record<string, Spot> = {};
  private spots: Record<string, Spot> = {};
  private grown = new Map<string, number>();
  private merging = new Map<string, { t: number; done: () => void }>();
  private liveY = 0;
  private targetY = 0;
  /** Commit the eye is on, when it is not the live one. */
  private chosen: number | null = null;
  private moving = false;
  /** The eye under a finger, or on its way to a stop. */
  private held: number | null = null;
  private grab: { y: number; u: number; id: number } | null = null;
  private readonly home: FlatPlace | null;
  private up = 1;
  private opening = 0;
  private closing: { at: number; done: () => void } | null = null;
  private dirty = true;
  private frame = 0;
  private lit = 0;
  private readonly observer: ResizeObserver;

  constructor(
    private readonly parts: Parts,
    name: string,
  ) {
    this.metal = new Metal(parts.page);
    this.home = place?.name === name ? place.at : null;
    if (this.home && !stillness()) {
      this.up = 0;
      this.opening = performance.now();
    }
    this.observer = new ResizeObserver(() => this.layout());
    this.observer.observe(parts.scroller);
    parts.eye.addEventListener("pointerdown", this.press);
    parts.eye.addEventListener("pointermove", this.drag);
    parts.eye.addEventListener("pointerup", this.release);
    parts.eye.addEventListener("pointercancel", this.release);
    document.addEventListener("visibilitychange", this.wake);
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    this.observer.disconnect();
    document.removeEventListener("visibilitychange", this.wake);
    const eye = this.parts.eye;
    eye.removeEventListener("pointerdown", this.press);
    eye.removeEventListener("pointermove", this.drag);
    eye.removeEventListener("pointerup", this.release);
    eye.removeEventListener("pointercancel", this.release);
    this.metal.destroy();
  }

  set(model: WireModel, chosen: number | null, moving: boolean) {
    this.model = model;
    this.chosen = chosen !== null && chosen < model.commits.length ? chosen : null;
    this.moving = moving;
    this.layout();
  }

  /** Bend a branch back into the trunk; resolves when it is there. */
  merge(id: string): Promise<void> {
    if (stillness() || !this.spots[id]) return Promise.resolve();
    return new Promise((done) => {
      this.merging.set(id, { t: 0, done });
      this.wake();
    });
  }

  /** Lie back down in the list, then call `done`. */
  close(done: () => void) {
    if (!this.home || stillness()) return done();
    if (this.closing) return;
    this.held = null;
    this.chosen = null;
    this.opening = 0;
    this.closing = { at: performance.now(), done };
    this.wake();
  }

  private layout() {
    const { scroller, stage } = this.parts;
    const { rows, height } = rowsOf(this.model, scroller.clientHeight - stage.offsetTop - 24);
    const { spots, liveY } = standing(this.model, rows);
    const first = !this.rows.length;
    this.rows = rows;
    this.height = height;
    this.targetY = liveY;
    if (first || !this.liveY) this.liveY = liveY;
    // When the live version changes, u = 0 moves with it: shift, so nothing jumps on screen.
    else if (this.zero !== this.model.commits[this.model.live]?.id) {
      const was = this.zero ? spots[this.zero] : undefined;
      const by = was && this.zero && this.spots[this.zero] ? was.u - this.spots[this.zero].u : 0;
      for (const id in this.spots) this.spots[id].u += by;
      this.liveY += by;
    }
    this.zero = this.model.commits[this.model.live]?.id ?? "";
    this.target = spots;
    for (const id in spots) {
      if (this.spots[id]) continue;
      this.spots[id] = { ...spots[id] };
      this.grown.set(id, first ? 1 : 0);
    }
    for (const id in this.spots) if (!spots[id]) delete this.spots[id];
    stage.style.height = `${height}px`;
    this.dirty = true;
    this.wake();
  }
  private zero = "";

  private readonly wake = () => {
    if (this.frame === 0 && !document.hidden) this.frame = requestAnimationFrame(this.step);
  };

  private readonly step = (now: number) => {
    this.frame = 0;
    const speed = stillness() ? 1 : 0.2;
    let busy = this.dirty;
    this.dirty = false;
    for (const id in this.target) {
      const from = this.spots[id];
      const to = this.target[id];
      for (const axis of ["u", "v"] as const) {
        const gap = to[axis] - from[axis];
        if (Math.abs(gap) > 0.3) {
          from[axis] += gap * speed;
          busy = true;
        } else from[axis] = to[axis];
      }
    }
    const gap = this.targetY - this.liveY;
    if (Math.abs(gap) > 0.3) {
      this.liveY += gap * speed;
      busy = true;
    } else this.liveY = this.targetY;
    for (const [id, t] of this.grown) {
      if (t >= 1) continue;
      this.grown.set(id, stillness() ? 1 : Math.min(1, t + 0.035));
      busy = true;
    }
    for (const merge of this.merging.values()) {
      if (merge.t >= 1) continue;
      merge.t = Math.min(1, merge.t + 0.045);
      busy = true;
      if (merge.t === 1) merge.done();
    }
    if (this.opening) {
      this.up = clamp((now - this.opening) / OPEN_MS, 0, 1);
      if (this.up === 1) this.opening = 0;
      busy = true;
    }
    if (this.closing) {
      this.up = 1 - clamp((now - this.closing.at) / CLOSE_MS, 0, 1);
      busy = true;
    }
    if (this.held !== null && !this.grab) {
      const rest = this.spotOf(this.chosen ?? this.model.live);
      this.held = Math.abs(rest - this.held) < 0.5 ? null : mix(this.held, rest, stillness() ? 1 : 0.3);
      busy = true;
    }

    const alive = !stillness() && (this.moving || this.model.tasks.some((t) => t.mark === "run"));
    if (busy) this.draw(now / 1000);
    else if (alive && now - this.lit > FRAME_MS) {
      this.lit = now;
      this.metal.light(now / 1000, [0, 0, this.x + 90, this.parts.stage.offsetTop + this.height]);
    }
    if (this.closing && this.up === 0) {
      this.closing.done();
      return;
    }
    if (busy || alive) this.wake();
  };

  /** The trunk's x on the page. */
  private get x() {
    return this.parts.stage.offsetLeft + 76;
  }
  private spotOf(index: number) {
    return this.spots[this.model.commits[index]?.id]?.u ?? 0;
  }

  private draw(time: number) {
    const { page, scroller, stage, labels, eye } = this.parts;
    const m = this.model;
    const t = this.up;
    const e = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    const top = stage.offsetTop;
    const home = this.home ?? { x: 0, y: 0, scale: 1, r: 5 };
    const box = page.getBoundingClientRect();
    const lying = e < 1 ? flat(m, home.scale) : this.spots;
    const x0 = mix(home.x - box.left, this.x, e);
    const y0 = mix(home.y - box.top, top + this.liveY, e);
    const cos = Math.cos((e * Math.PI) / 2);
    const sin = Math.sin((e * Math.PI) / 2);
    const at = (u: number, v: number): [number, number] => [x0 + cos * u + sin * v, y0 - sin * u + cos * v];
    const spot = (id: string): Spot => {
      const up = this.spots[id];
      const down = lying[id] ?? up;
      return { u: mix(down.u, up.u, e), v: mix(down.v, up.v, e) };
    };

    const live = m.live >= 0 ? spot(m.commits[m.live].id).u : 0;
    const eyeU = this.held ?? (this.chosen !== null ? spot(m.commits[this.chosen].id).u : live);
    const [ex, ey] = at(eyeU, 0);
    const metal = this.metal;
    metal.resize(page.clientWidth, Math.max(scroller.clientHeight, top + this.height + 40));
    metal.eye = [ex, ey, m.live < 0 ? 0 : e];
    const end = top + this.height;
    metal.fade = e < 1 ? [mix(metal.height * 2, end - 96, e), mix(metal.height * 2 + 1, end - 8, e)] : [end - 96, end - 8];
    metal.paint(
      () =>
        drawWire(metal, m, at, {
          spot,
          r: mix(home.r, 8, e),
          bend: mix(18 * home.scale, 34, e),
          from: mix(-home.x - 20, -560, e),
          side: mix(-9, -26, e),
          collar: e < 0.9,
          span: Math.abs(eyeU - live) > 4 ? [live, eyeU] : null,
          grown: (id) => this.grown.get(id) ?? 1,
          merging: (id) => this.merging.get(id)?.t ?? 0,
        }),
      time,
    );

    eye.style.transform = `translate(${ex - stage.offsetLeft}px,${ey - top}px) scale(${mix(0.3, 1, e)})`;
    eye.style.opacity = String(e);
    const shown = clamp(e * 2.2 - 1.2, 0, 1);
    const rowY = new Map(this.rows.map((r) => [r.id, r.y]));
    for (const label of labels.children as HTMLCollectionOf<HTMLElement>) {
      const id = label.dataset.id ?? "";
      const y = this.spots[id] ? this.liveY - this.spots[id].u : (rowY.get(id) ?? 0);
      label.style.transform = `translate(${(1 - shown) * 24}px,${y}px) translateY(-50%)`;
      label.style.opacity = String(shown);
    }
  }

  private readonly press = (event: PointerEvent) => {
    if (this.up < 1 || this.moving || this.model.live < 0 || this.stops.length < 2) return;
    this.parts.eye.setPointerCapture(event.pointerId);
    this.grab = { y: event.clientY, u: this.spotOf(this.chosen ?? this.model.live), id: event.pointerId };
  };
  private readonly drag = (event: PointerEvent) => {
    if (!this.grab) return;
    const places = this.stops.map((i) => [i, this.spotOf(i)] as const);
    const reach = places.map(([, u]) => u);
    this.held = clamp(this.grab.u + this.grab.y - event.clientY, Math.min(...reach), Math.max(...reach));
    const held = this.held;
    const [near] = places.reduce((a, b) => (Math.abs(b[1] - held) < Math.abs(a[1] - held) ? b : a));
    if (near !== (this.chosen ?? this.model.live)) {
      this.chosen = near === this.model.live ? null : near;
      this.onChoose(near);
    }
    this.dirty = true;
    this.wake();
  };
  private readonly release = () => {
    this.grab = null;
    this.wake();
  };
}
