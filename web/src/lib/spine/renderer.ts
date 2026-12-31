/**
 * The lab as Ultron's spine: one steel vertebra per app, a pair of ribs per pod,
 * and the red cord that runs through them all.
 *
 * It lies in the page and scrolls with it, so the words beside it never drift;
 * scrolling only turns the point of view. It draws while something changes and
 * then stops, so an open page costs no battery.
 */

import { MESHES } from "./meshes";
import { FRAGMENT, VERTEX } from "./shader";

/** Ribs drawn per app: the largest pods. More would not fit in a vertebra. */
export const RIBS = 3;

export interface Vertebra {
  id: string;
  y: number;
  size: number;
  /** Length in pixels of each pair of ribs; 0 leaves the bare socket. */
  ribs: number[];
  /** 0 in line, 1 slipped out. */
  lost: number;
  /** 1 while it is pressed or chosen. */
  lit: number;
  /** 1 when it has the page to itself: the ribs open up. */
  open: number;
}

export interface Scene {
  width: number;
  height: number;
  /** The axis, and how far the longest rib may reach from it. */
  x: number;
  reach: number;
  vertebrae: Vertebra[];
  /** Where the cord begins and ends. */
  cord: [number, number];
  /** 0 to 1: what can no longer be confirmed must not look alive. */
  alive: number;
  /** Rods between the vertebrae; not when one stands alone. */
  joined: boolean;
}

export interface SpineRenderer {
  set: (scene: Scene) => void;
  /** The height the eye is at, in the scene. */
  look: (y: number) => void;
  /** The lamp follows the pointer, -1 to 1. */
  lean: (to: number) => void;
  /** The page moved under the scene: keep everything where it is on screen. */
  shift: (by: number) => void;
  destroy: () => void;
}

type Live = Vertebra & { to: Vertebra };
type MeshName = keyof typeof MESHES;
type Triple = [number, number, number];

const NO_RIB: [number, number, number] = [0, 0, 0];

function build(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "p");
  gl.bindAttribLocation(program, 1, "n");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);

  const meshes = {} as Record<MeshName, { array: WebGLVertexArrayObject; count: number }>;
  for (const name of Object.keys(MESHES) as MeshName[]) {
    const mesh = MESHES[name];
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    [mesh.points, mesh.normals].forEach((values, slot) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(values), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, 3, gl.FLOAT, false, 0, 0);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.index), gl.STATIC_DRAW);
    meshes[name] = { array, count: mesh.index.length };
  }
  const known = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!known.has(name)) known.set(name, gl.getUniformLocation(program, name));
    return known.get(name) ?? null;
  };
  return { meshes, at };
}

/** Puts a canvas in `host` and draws on it; null where WebGL 2 is missing. */
export function createSpine(host: HTMLElement): SpineRenderer | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
  const context = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: true });
  if (!context) return null;
  const gl = context;
  let kit = build(gl);
  if (!kit) return null;
  host.prepend(canvas);

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const live = new Map<string, Live>();
  let scene: Scene | undefined;
  let frame = 0;
  let before = 0;
  let eye = 0;
  const lamp = { at: 0, to: 0 };

  function wake() {
    if (frame || !scene || !kit) return;
    before = performance.now();
    frame = requestAnimationFrame(step);
  }

  function step(now: number) {
    frame = 0;
    const dt = Math.min(0.04, Math.max(0.004, (now - before) / 1000));
    before = now;
    let moving = false;
    const ease = (from: number, to: number, time: number, close: number) => {
      if (still.matches || Math.abs(to - from) <= close) return to;
      moving = true;
      return to + (from - to) * Math.exp(-dt / time);
    };
    for (const v of live.values()) {
      v.y = ease(v.y, v.to.y, 0.085, 0.2);
      v.size = ease(v.size, v.to.size, 0.085, 0.002);
      v.lost = ease(v.lost, v.to.lost, 0.14, 0.004);
      v.lit = ease(v.lit, v.to.lit, 0.05, 0.01);
      v.open = ease(v.open, v.to.open, 0.1, 0.004);
      v.ribs = v.to.ribs.map((to, i) => ease(v.ribs[i] ?? 0, to, 0.11, 0.2));
    }
    lamp.at = ease(lamp.at, lamp.to, 0.12, 0.004);
    draw();
    if (moving) wake();
  }

  function draw() {
    if (!scene || !kit) return;
    const { meshes, at } = kit;
    const { width, height, x, reach, cord, alive, joined } = scene;
    const shown = [...live.values()].filter((v) => v.y > -160 && v.y < height + 160).sort((a, b) => a.y - b.y);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(at("uSize"), width, height);
    gl.uniform1f(at("uLean"), lamp.at);
    gl.uniform4f(at("uFade"), cord[0], cord[0] + 30, cord[1] - 48, cord[1]);
    const wounds = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    shown
      .filter((v) => v.lost > 0.02)
      .slice(0, 3)
      .forEach((v, i) => wounds.set([x - 14 * v.size, v.y + 4 * v.size, v.lost * alive, 30 * v.size], i * 4));
    gl.uniform4fv(at("uWound"), wounds);

    const put = (name: MeshName, place: Triple, stretch: Triple, tilt: number, turn: number, rib: Triple, kind: number, lit: number, size: number) => {
      gl.uniform3f(at("uAt"), ...place);
      gl.uniform3f(at("uScale"), ...stretch);
      gl.uniform3f(at("uView"), x, eye, size);
      gl.uniform1f(at("uTilt"), tilt);
      gl.uniform1f(at("uTurn"), turn);
      gl.uniform4f(at("uRib"), ...rib, reach / size);
      gl.uniform1f(at("uKind"), kind);
      gl.uniform2f(at("uLight"), lit, alive);
      gl.bindVertexArray(meshes[name].array);
      gl.drawElements(gl.TRIANGLES, meshes[name].count, gl.UNSIGNED_SHORT, 0);
    };

    shown.forEach((v, i) => {
      const s = v.size;
      const place: Triple = [x + v.lost * 15 * s, v.y, v.lost * 7 * s];
      // One that is only hurt barely leans, or its ribs would run into the words.
      const tilt = v.lost * v.lost * 0.2;
      const turn = lamp.at * 0.16 + v.lost * 0.35;
      put("body", place, [1, 1, 1], tilt, turn, NO_RIB, 0, v.lit, s);
      put("blade", place, [1, 1, 1], tilt, turn, NO_RIB, 0, v.lit, s);

      const pairs = v.ribs.length;
      const crowded = pairs > 2;
      const gap = (crowded ? 16 : 20) + v.open * (crowded ? 2 : 6);
      v.ribs.forEach((length, j) => {
        const y = v.y + ((j - (pairs - 1) / 2) * gap - 2) * s;
        for (const side of [1, -1]) {
          put("collar", [place[0], y + v.lost * side * 3 * s, place[2]], [side, pairs > 1 ? 0.62 : 1, pairs > 1 ? 0.8 : 1], tilt, turn, NO_RIB, 0, v.lit, s);
          if (length > 0.6) put("rib", [place[0], y, place[2]], [1, 1, 1], tilt, turn, [length / s, crowded ? 6 : 8, side], 0, v.lit, s);
        }
      });

      const next = shown[i + 1];
      if (!joined || !next) return;
      const from = v.y + 30 * s;
      const to = next.y - 30 * next.size;
      if (to > from && to - from < 140)
        for (const side of [-1, 1]) put("rod", [x + side * 13 * s, (from + to) / 2, 2], [2.6, to - from + 6, 2.6], 0, 0, NO_RIB, 1, 0, 1);
    });
    const thick = joined ? 5 : 9.3;
    put("rod", [x, (cord[0] + cord[1]) / 2, -2], [thick, cord[1] - cord[0], thick], 0, 0, NO_RIB, 2, 0, 1);
  }

  // iOS may drop the context while the app is in the background.
  const lost = (event: Event) => {
    event.preventDefault();
    kit = null;
  };
  const restored = () => {
    kit = build(gl);
    wake();
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);

  return {
    set(next) {
      if (!scene || next.width !== scene.width || next.height !== scene.height) {
        // Small lines need the extra pixels even on a plain monitor; a very long page gets fewer.
        const ratio = Math.min(Math.max(devicePixelRatio || 1, next.width > 600 ? 2 : 1), 2, Math.sqrt(9e6 / (next.width * next.height)), 4096 / next.height);
        canvas.width = Math.max(1, Math.round(next.width * ratio));
        canvas.height = Math.max(1, Math.round(next.height * ratio));
        canvas.style.width = `${next.width}px`;
        canvas.style.height = `${next.height}px`;
      }
      scene = next;
      const ids = new Set(next.vertebrae.map((v) => v.id));
      for (const id of live.keys()) if (!ids.has(id)) live.delete(id);
      for (const to of next.vertebrae) {
        const known = live.get(to.id);
        if (known) known.to = to;
        else live.set(to.id, { ...to, to });
      }
      wake();
    },
    look(y) {
      if (y === eye) return;
      eye = y;
      wake();
    },
    lean(to) {
      lamp.to = to;
      wake();
    },
    shift(by) {
      for (const v of live.values()) v.y += by;
    },
    destroy() {
      cancelAnimationFrame(frame);
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };
}
