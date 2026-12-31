/**
 * Draws the mouth. Like the mask it runs only while something changes: at rest
 * a phone left on the chat spends nothing on it.
 */

import { groundOf } from "../mask/renderer";
import { FRAGMENT, SLATS, VERTEX } from "./shader";

export interface Slat {
  /** 0 to 1. */
  height: number;
  red: boolean;
}

export interface VoiceState {
  slats: Slat[];
  /** Half the opening between the lips. */
  open: number;
  /** The light behind the slats. */
  glow: number;
  /** The slat under the finger, or -1. */
  picked: number;
  /** 0 to 1: how far an approval has been held. It fills the slats from the middle. */
  hold: number;
}

export interface VoiceRenderer {
  set: (state: VoiceState) => void;
  /** Turn the head a little towards a side, -1 to 1. */
  lean: (to: number) => void;
  /** The slat at a point of the screen. */
  at: (clientX: number) => number;
  destroy: () => void;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const ROUND = 0.93;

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
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "q");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  return { size: at("uR"), ratio: at("uD"), ground: at("uGround"), slats: at("uB"), count: at("uN"), glow: at("uG"), open: at("uO"), lean: at("uL") };
}

/** Puts a canvas in `host` and draws on it; null where WebGL 2 is missing. */
export function createVoice(host: HTMLElement): VoiceRenderer | null {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
  const context = canvas.getContext("webgl2", { alpha: false, antialias: false });
  if (!context) return null;
  const gl = context;
  let uniforms = build(gl);
  if (!uniforms) return null;
  host.prepend(canvas);

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const ground = groundOf(host);
  const slats = new Float32Array(SLATS * 3);
  const eased = { count: 32, open: 0.05, glow: 0, lean: 0 };
  let state: VoiceState | undefined;
  let leaning = 0;
  let width = 0;
  let tall = 0;
  let ratio = 1;
  let frame = 0;
  let before = 0;

  function resize() {
    width = host.clientWidth;
    tall = host.clientHeight;
    ratio = Math.min(2.5, devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(tall * ratio));
  }

  function wake() {
    if (frame || !state || !uniforms) return;
    before = performance.now();
    frame = requestAnimationFrame(draw);
  }

  function draw(now: number) {
    frame = 0;
    if (!state || !uniforms || !width || !tall) return;
    const dt = clamp((now - before) / 1000, 0.004, 0.04);
    before = now;
    let moving = false;
    const ease = (from: number, to: number, time: number) => {
      const next = still.matches ? to : to + (from - to) * Math.exp(-dt / time);
      if (Math.abs(next - to) <= 0.003) return to;
      moving = true;
      return next;
    };
    const count = clamp(state.slats.length || 32, 9, SLATS);
    eased.count = ease(eased.count, count, 0.08);
    eased.open = ease(eased.open, state.open, 0.16);
    eased.glow = ease(eased.glow, state.glow, 0.18);
    eased.lean = ease(eased.lean, leaning, 0.12);
    for (let i = 0; i < SLATS; i++) {
      const slat = state.slats[i];
      const held = state.hold > 0 && state.hold >= Math.abs(i - (count - 1) / 2) / (count / 2);
      let height = held ? 1 : (slat?.height ?? 0);
      if (state.picked >= 0 && slat) height += (1 - height) * 0.6 * Math.max(0, 1 - Math.abs(i - state.picked) / 2.2);
      slats[i * 3] = ease(slats[i * 3], height, 0.05);
      slats[i * 3 + 1] = ease(slats[i * 3 + 1], held || slat?.red ? 1 : 0, 0.09);
      slats[i * 3 + 2] = ease(slats[i * 3 + 2], i === state.picked ? 1 : 0, 0.04);
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniforms.size, canvas.width, canvas.height);
    gl.uniform1f(uniforms.ratio, ratio);
    gl.uniform3f(uniforms.ground, ...ground);
    gl.uniform3fv(uniforms.slats, slats);
    gl.uniform1f(uniforms.count, eased.count);
    gl.uniform1f(uniforms.glow, eased.glow);
    gl.uniform1f(uniforms.open, eased.open);
    gl.uniform1f(uniforms.lean, eased.lean);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (moving) wake();
  }

  const observer = new ResizeObserver(() => {
    if (host.clientWidth === width && host.clientHeight === tall) return;
    resize();
    // At once: a cleared canvas would flash while the stage changes height.
    if (state && !frame) {
      before = performance.now();
      draw(before);
    }
  });
  observer.observe(host);
  // iOS may drop the context while the app is in the background.
  const lost = (event: Event) => {
    event.preventDefault();
    uniforms = null;
  };
  const restored = () => {
    uniforms = build(gl);
    wake();
  };
  canvas.addEventListener("webglcontextlost", lost);
  canvas.addEventListener("webglcontextrestored", restored);
  resize();

  return {
    set(next) {
      state = next;
      wake();
    },
    lean(to) {
      leaning = clamp(to, -1, 1);
      wake();
    },
    at(clientX) {
      const box = host.getBoundingClientRect();
      const count = state?.slats.length ?? 0;
      // The same rounding as in the shader: slats narrow towards the corners.
      const x = (clientX - box.left - box.width / 2) / Math.min(box.width * 0.485, box.height * 1.25);
      const u = Math.asin(clamp(x * ROUND, -1, 1)) / Math.asin(ROUND);
      return clamp(Math.floor((u / 2 + 0.5) * Math.max(count, 9)), 0, count - 1);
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
