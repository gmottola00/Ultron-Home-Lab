/**
 * Ultron's face as dark metal: a height map lit by one lamp above, split into
 * plates, with 24 slots for a mouth.
 *
 * It draws only while something changes. At rest nothing runs, so a phone left
 * on the status page costs no battery for it.
 *
 * Face coordinates: x from -1 to 1, y from -1.3 (chin) to 1.3 (brow).
 */

import { FRAGMENT, VERTEX } from "./shader";

export interface MaskState {
  seeds: [number, number][];
  /** Per plate, 0 whole to 1 lost. */
  damage: number[];
  /** Per hour, -1 no reading, 0 fine, 1 red. */
  heat: number[];
  /** Plate index, or -1. */
  selected: number;
  /** Hour index, or -1. */
  hour: number;
  /** Light in the eyes, 0 to 1. */
  eyes: number;
}

export interface MaskRenderer {
  set: (state: MaskState) => void;
  /** Turn the light towards a point of the face. */
  aim: (x: number, y: number) => void;
  /** Screen point to face coordinates. */
  at: (clientX: number, clientY: number) => [number, number];
  destroy: () => void;
}

const PLATES = 18;
const TW = 420;
const TH = 620;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Half width and depth of the head, by height. */
const WIDTH = [[-1.3, 0.26], [-1.12, 0.38], [-0.8, 0.56], [-0.4, 0.72], [0, 0.8], [0.4, 0.82], [0.8, 0.74], [1.3, 0.4]];
const DEPTH = [[-1.3, 0.6], [-1.05, 0.8], [-0.7, 0.77], [-0.45, 0.72], [-0.2, 0.73], [0.15, 0.75], [0.42, 0.87], [0.8, 0.76], [1.3, 0.4]];

function lookup(table: number[][], y: number): number {
  for (let i = 1; i < table.length; i++) {
    if (y > table[i][0]) continue;
    const [a, b] = table[i - 1];
    const [c, d] = table[i];
    return b + ((d - b) * (y - a)) / (c - a);
  }
  return table[table.length - 1][1];
}

function height(x: number, y: number): number {
  const a = Math.abs(x);
  const u = Math.min(1, a / lookup(WIDTH, y));
  let z =
    lookup(DEPTH, y) *
    (u < 0.42 ? 1 - (0.12 * u) / 0.42 : 0.88 * Math.pow(Math.max(0, 1 - ((u - 0.42) / 0.58) ** 2.1), 0.62));
  // The brow, and the sockets under it.
  const b = y - (0.15 + (0.29 * Math.min(a, 0.7)) / 0.6);
  if (b > 0) z += 0.1 * Math.exp(-b / 0.1) * (1 - 0.3 * u);
  else z -= 0.13 * Math.exp(-(((b + 0.09) / 0.12) ** 2)) * Math.min(1, a / 0.12);
  // The bridge of the nose.
  const f = clamp((0.34 - y) / 0.3, 0, 1);
  z += 0.12 * f * f * (3 - 2 * f) * Math.max(0, 1 - a / (0.07 + 0.07 * Math.max(0, 0.24 - y))) * clamp((y + 0.42) / 0.4, 0, 1);
  // Cheekbones and chin.
  if (a > 0.18) z += 0.075 * Math.exp(-(((y - (-0.1 + 0.36 * (a - 0.3))) / 0.075) ** 2)) * clamp((a - 0.18) / 0.12, 0, 1);
  if (y < -0.86) z += 0.05 * Math.max(0, 1 - a / 0.3);
  return z;
}

let normals: Float32Array | undefined;

/** Computed once per visit: it never changes. */
function normalMap(): Float32Array {
  if (normals) return normals;
  let z = new Float32Array(TW * TH);
  for (let j = 0; j < TH; j++)
    for (let i = 0; i < TW; i++) z[j * TW + i] = height((i / (TW - 1) - 0.5) * 2, (j / (TH - 1) - 0.5) * 2.6);
  // Soften every edge a little, as if it had been machined.
  for (let pass = 0; pass < 3; pass++) {
    const from = z;
    z = from.slice();
    for (let j = 1; j < TH - 1; j++)
      for (let i = 1; i < TW - 1; i++) {
        const o = j * TW + i;
        const sides = from[o - 1] + from[o + 1] + from[o - TW] + from[o + TW];
        const corners = from[o - 1 - TW] + from[o + 1 - TW] + from[o - 1 + TW] + from[o + 1 + TW];
        z[o] = (from[o] * 4 + sides * 2 + corners) / 16;
      }
  }
  const out = new Float32Array(TW * TH * 4);
  for (let j = 0; j < TH; j++)
    for (let i = 0; i < TW; i++) {
      const o = j * TW + i;
      const x = (z[o + (i < TW - 1 ? 1 : 0)] - z[o - (i ? 1 : 0)]) / (4 / (TW - 1));
      const y = (z[Math.min(TH - 1, j + 1) * TW + i] - z[Math.max(0, j - 1) * TW + i]) / (5.2 / (TH - 1));
      const l = Math.hypot(x, y, 1);
      out.set([-x / l, -y / l, 1 / l, z[o]], o * 4);
    }
  normals = out;
  return out;
}

/** The page's own ground as 0..1 RGB, so the scene has no edge. */
export function groundOf(el: HTMLElement): [number, number, number] {
  const probe = document.createElement("canvas").getContext("2d");
  if (!probe) return [0.03, 0.02, 0.02];
  probe.fillStyle = getComputedStyle(el).backgroundColor;
  probe.fillRect(0, 0, 1, 1);
  const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  return [r / 255, g / 255, b / 255];
}

function build(gl: WebGL2RenderingContext): WebGLProgram | null {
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
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "q");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, TW, TH, 0, gl.RGBA, gl.FLOAT, normalMap());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return program;
}

/** Puts a canvas in `host` and draws on it; null where WebGL 2 is missing. */
export function createMask(host: HTMLElement): MaskRenderer | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  const context = canvas.getContext("webgl2", { alpha: false, antialias: false });
  if (!context) return null;
  const gl = context;
  let program = build(gl);
  if (!program) return null;
  host.prepend(canvas);

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const ground = groundOf(host);
  let state: MaskState | undefined;
  let width = 0;
  let tall = 0;
  let ratio = 1;
  let scale = 1;
  let middle = 0;
  let frame = 0;
  let before = 0;
  const target = { x: 0, y: 0 };
  const light = { x: 0, y: 0 };
  const damage = new Float32Array(PLATES);
  const eased = { eyes: 0, plate: 0, slot: 0 };
  // Kept after the selection ends, so that it fades where it was.
  let plate = -1;
  let slot = -1;

  function resize() {
    width = host.clientWidth;
    tall = host.clientHeight;
    ratio = Math.min(2.5, devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(tall * ratio));
    scale = Math.min(width / 1.24, tall / 1.5);
    middle = tall * 0.5 - scale * 0.17;
  }

  function wake() {
    if (frame || !state || !program) return;
    before = performance.now();
    frame = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    frame = 0;
    if (!state || !program || !width || !tall) return;
    const dt = clamp((now - before) / 1000, 0.004, 0.04);
    before = now;
    let moving = false;
    const ease = (from: number, to: number, time: number) => {
      const next = still.matches ? to : from + (to - from) * (1 - Math.exp(-dt / time));
      if (Math.abs(next - to) <= 0.003) return to;
      moving = true;
      return next;
    };
    light.x = ease(light.x, target.x, 0.12);
    light.y = ease(light.y, target.y, 0.12);
    eased.eyes = ease(eased.eyes, state.eyes, 0.22);
    eased.plate = ease(eased.plate, state.selected >= 0 ? 1 : 0, 0.07);
    eased.slot = ease(eased.slot, state.hour >= 0 ? 1 : 0, 0.05);
    for (let i = 0; i < PLATES; i++) damage[i] = ease(damage[i], state.damage[i] ?? 0, 0.12);
    if (state.selected >= 0) plate = state.selected;
    if (state.hour >= 0) slot = state.hour;

    const at = (name: string) => gl.getUniformLocation(program as WebGLProgram, name);
    const seeds = new Float32Array(PLATES * 2);
    state.seeds.forEach(([x, y], i) => seeds.set([x, y], i * 2));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(at("uR"), canvas.width, canvas.height);
    gl.uniform2f(at("uL"), light.x, light.y);
    gl.uniform3f(at("uG"), ...ground);
    gl.uniform2fv(at("uP"), seeds);
    gl.uniform1i(at("uN"), state.seeds.length);
    gl.uniform1fv(at("uB"), damage);
    gl.uniform1fv(at("uHeat"), new Float32Array(state.heat));
    gl.uniform1f(at("uS"), scale * ratio);
    gl.uniform1f(at("uY"), (tall - middle) * ratio);
    gl.uniform1f(at("uE"), eased.eyes);
    gl.uniform1f(at("uSel"), plate);
    gl.uniform1f(at("uK"), eased.plate);
    gl.uniform1f(at("uH"), slot);
    gl.uniform1f(at("uV"), eased.slot);
    // Narrower than the window means it stands beside the words.
    gl.uniform1f(at("uF"), width < innerWidth ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (moving) wake();
  }

  const observer = new ResizeObserver(() => {
    if (host.clientWidth === width && host.clientHeight === tall) return;
    resize();
    wake();
  });
  observer.observe(host);
  // iOS may drop the context while the app is in the background.
  const lost = (event: Event) => {
    event.preventDefault();
    program = null;
  };
  const restored = () => {
    program = build(gl);
    wake();
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  resize();

  return {
    set(next) {
      // The first look is the truth at once; only changes after it are seen to happen.
      if (!state) next.damage.forEach((d, i) => (damage[i] = d));
      state = next;
      wake();
    },
    aim(x, y) {
      target.x = clamp(x, -1, 1);
      target.y = clamp(y, -1, 1);
      wake();
    },
    at(clientX, clientY) {
      const box = host.getBoundingClientRect();
      return [(clientX - box.left - width / 2) / scale, (middle - (clientY - box.top)) / scale];
    },
    destroy() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("webglcontextlost", lost);
      canvas.removeEventListener("webglcontextrestored", restored);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      canvas.remove();
    },
  };
}
