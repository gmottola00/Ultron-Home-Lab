/**
 * Steel bars on the page's own ground. Shapes are painted on a 2D canvas as a
 * height map (red: height, green: red-hot, blue: running light), and one WebGL
 * pass lights it with a lamp above and the red of Ultron's eye.
 *
 * Nothing is drawn unless someone asks: at rest it costs no battery.
 */

import { groundOf } from "../mask/renderer";

const VERTEX = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

const FRAGMENT = `precision highp float;
uniform sampler2D map;
uniform vec2 size;    // css px
uniform float ratio;  // device px per css px
uniform float time;
uniform vec3 eye;     // x, y, strength
uniform vec2 fade;    // from, to: the picture ends here
uniform float line;   // x of the "live" line, or -1
uniform vec3 ground;

float high(vec2 p) { return texture2D(map, p / size).r * 16.; }
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, size.y * ratio - gl_FragCoord.y) / ratio;
  vec4 m = texture2D(map, p / size);
  float h = m.r * 16.;
  float d = .8;
  vec2 slope = vec2(high(p + vec2(d, 0.)) - high(p - vec2(d, 0.)), high(p + vec2(0., d)) - high(p - vec2(0., d))) / (2. * d);
  vec2 lamp = vec2(-.62, -.785);
  vec2 e = eye.xy - p;
  float far = length(e);
  float glow = eye.z / (1. + far * far / 2600.) * smoothstep(300., 60., far);

  float shadow = 0.;
  for (int i = 1; i < 9; i++) {
    float k = float(i) * 2.2;
    shadow = max(shadow, smoothstep(0., 3., high(p + lamp * k) - h - k * .42));
  }
  float near = 0.;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * .785;
    near += max(0., high(p + vec2(cos(a), sin(a)) * 7.) - h);
  }
  near = clamp(near / 40., 0., .7);

  float off = abs(p.x - line);
  float beam = line < 0. ? 0. : smoothstep(28., 72., p.y) * smoothstep(size.y, size.y - 48., p.y);

  vec3 c = ground * (1. - .8 * shadow) * (1. - near * .7);
  c += vec3(1., .07, .09) * glow * .2 * (1. - shadow * .6);
  c += vec3(1., .09, .11) * beam * (.9 * smoothstep(1.4, .5, off) + .13 * exp(-off / 9.) + .05 * exp(-off / 34.));

  if (h > .25) {
    vec3 n = normalize(vec3(-slope, .62));
    vec3 r = 2. * n.z * n - vec3(0., 0., 1.);
    float a = dot(r.xy, lamp);
    float brushed = hash(vec2(floor(p.y * ratio * .5), floor(p.x * ratio / 14.))) * .5 + hash(vec2(floor(p.x * ratio * .5), floor(p.y * ratio / 14.))) * .5;
    float box = smoothstep(.12, .62, a) * (1. - .75 * smoothstep(.86, 1., a));
    float rim = smoothstep(.72, .98, -a) * .22;
    vec3 steel = vec3(.80, .83, .87) * (box * (.78 + brushed * .3) + rim + .045 + .05 * n.z) * (1. - shadow * .75);
    steel += vec3(1., .09, .1) * max(0., dot(n, normalize(vec3(e, 26.)))) * glow * 1.5;
    steel += vec3(1., .08, .1) * beam * exp(-off / 16.) * (.25 + .6 * max(0., n.x * sign(line - p.x)));
    float wave = .55 + .45 * sin(time * 4. - (p.x - p.y) * .12);
    steel = mix(steel, vec3(1., .93, .9) * (.35 + .65 * wave) * (.45 + .55 * n.z), m.b * .85);
    steel = mix(steel, mix(vec3(.75, .03, .06), vec3(1., .55, .5), pow(n.z, 5.)), m.g);
    c = mix(c, steel, smoothstep(.25, 1.1, h));
  }
  float seen = 1. - smoothstep(fade.x, fade.y, p.y);
  gl_FragColor = vec4(c * seen, seen);
}`;

export type Box = [x: number, y: number, width: number, height: number];

interface TubeLook {
  /** 0 steel to 1 red-hot. */
  hot?: number;
  /** 0 still to 1 with light running along it. */
  run?: number;
  cap?: CanvasLineCap;
  lift?: number;
}

const MAX_PIXELS = 9e6;
const UNIFORMS = ["size", "ratio", "time", "eye", "fade", "line", "ground"] as const;

export class Metal {
  width = 0;
  height = 0;
  eye: [x: number, y: number, strength: number] = [0, 0, 0];
  fade: [from: number, to: number] = [1e5, 1e5 + 1];
  line = -1;

  readonly canvas = document.createElement("canvas");
  private readonly map = document.createElement("canvas");
  private readonly pen = this.map.getContext("2d");
  private readonly gl: WebGLRenderingContext | null;
  private readonly at = {} as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  private readonly ground: [number, number, number];
  private ratio = 1;
  private last = 0;

  constructor(host: HTMLElement) {
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.style.cssText = "position:absolute;left:0;top:0;pointer-events:none";
    host.prepend(this.canvas);
    this.ground = groundOf(host);
    this.gl = this.canvas.getContext("webgl", { antialias: false, preserveDrawingBuffer: true });
    this.build();
    // iOS takes the context from a page in the background, and gives it back later.
    this.canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
    this.canvas.addEventListener("webglcontextrestored", () => {
      this.build();
      this.upload();
      this.light(this.last);
    });
  }

  private build() {
    const gl = this.gl;
    if (!gl) return;
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type);
      if (!shader) return;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    for (const name of UNIFORMS) this.at[name] = gl.getUniformLocation(program, name);
  }

  resize(width: number, height: number) {
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const ratio = Math.min(2, devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (w * h)));
    if (w === this.width && h === this.height && ratio === this.ratio) return;
    this.width = w;
    this.height = h;
    this.ratio = ratio;
    for (const canvas of [this.canvas, this.map]) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
    }
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
  }

  /** Paint the shapes again, then light them. */
  paint(shapes: (metal: Metal) => void, time = 0) {
    const pen = this.pen;
    if (!pen) return;
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.globalCompositeOperation = "source-over";
    pen.fillStyle = "#000";
    pen.fillRect(0, 0, this.map.width, this.map.height);
    pen.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    pen.globalCompositeOperation = "lighten";
    pen.lineJoin = "round";
    shapes(this);
    this.upload();
    this.light(time);
  }

  private upload() {
    const gl = this.gl;
    if (gl && this.map.width) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.map);
  }

  /** Light what is painted; only inside `box` when given, which is what a running light costs. */
  light(time: number, box?: Box) {
    this.last = time;
    const gl = this.gl;
    if (!gl || gl.isContextLost()) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform2f(this.at.size, this.width, this.height);
    gl.uniform1f(this.at.ratio, this.ratio);
    gl.uniform1f(this.at.time, time);
    gl.uniform3f(this.at.eye, ...this.eye);
    gl.uniform2f(this.at.fade, ...this.fade);
    gl.uniform1f(this.at.line, this.line);
    gl.uniform3f(this.at.ground, ...this.ground);
    if (box) {
      const [x, y, w, h] = box.map((v) => v * this.ratio);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(Math.floor(x), Math.floor(this.canvas.height - y - h), Math.ceil(w), Math.ceil(h));
    } else gl.disable(gl.SCISSOR_TEST);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** A round bar of radius `r` along a path: strokes from wide and low to narrow and high. */
  tube(path: Path2D, r: number, { hot = 0, run = 0, cap = "round", lift = 0 }: TubeLook = {}) {
    const pen = this.pen;
    if (!pen) return;
    pen.lineCap = cap;
    const steps = Math.ceil(r * 2) + 3;
    for (let i = 0; i <= steps; i++) {
      const h = i / steps;
      pen.lineWidth = Math.max(0.3, 2 * r * Math.sqrt(1 - h * h));
      const height = Math.min(255, Math.round((h * r + lift) * 16));
      pen.strokeStyle = `rgb(${height},${Math.round(hot * 255)},${Math.round(run * 255)})`;
      pen.stroke(path);
    }
  }

  ball(x: number, y: number, r: number, look?: TubeLook) {
    this.tube(polyline([[x, y], [x + 0.01, y]]), r, look);
  }

  destroy() {
    this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
    this.canvas.remove();
  }
}

export function polyline(points: [number, number][]): Path2D {
  const path = new Path2D();
  points.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
  return path;
}

export const stillness = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
