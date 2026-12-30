export const VERTEX = `#version 300 es
in vec2 q;
void main() { gl_Position = vec4(q, 0., 1.); }`;

/** Array sizes match PLATES (18) in renderer.ts and HOURS (24). */
export const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D T;          // normals of the face
uniform vec2 uR, uL;          // canvas in pixels, where the light leans
uniform vec3 uG;              // the page's ground
uniform vec2 uP[18];          // plate seeds
uniform int uN;
uniform float uB[18];         // damage per plate
uniform float uHeat[24];      // per hour: -1 no reading, 0 fine, 1 red
uniform float uS, uY, uE;     // pixels per unit, centre from below, light in the eyes
uniform float uSel, uK, uH, uV, uF;
out vec4 o;

float hash(float n) { return fract(sin(n) * 43758.5453); }
float ns(float x) { float i = floor(x), f = fract(x); return mix(hash(i), hash(i + 1.), f * f * (3. - 2. * f)); }
// A dark studio: one long lamp above, a faint one at each side.
float env(vec3 r) {
  return .85 * smoothstep(.25, .62, r.y) * smoothstep(1., .7, r.y)
    + .10 * smoothstep(.55, .9, r.x + uL.x * .4) + .05 * smoothstep(.6, .95, -r.x);
}

void main() {
  vec2 p = (gl_FragCoord.xy - vec2(uR.x * .5, uY)) / uS;
  vec4 m = texture(T, vec2(p.x * .5 + .5, p.y / 2.6 + .5));
  float a = abs(p.x), px = 1. / uS;
  vec3 red = vec3(1., .105, .13);

  // Brushed along the face.
  float g = (ns(p.x * 330. + ns(p.y * 3.) * 2.) - .5) * .045 + (ns(p.x * 1100.) - .5) * .03;
  vec3 N = normalize(m.xyz + vec3(g, 0., 0.));

  // The plate this point belongs to, and how far the seam is.
  float d1 = 9., d2 = 9.; int k = -1;
  for (int i = 0; i < uN; i++) {
    float d = length((p - uP[i]) * vec2(1.1, 1.));
    if (d < d1) { d2 = d1; d1 = d; k = i; } else if (d < d2) d2 = d;
  }
  float seam = (d2 - d1) * .5;
  float lost = k < 0 ? 0. : uB[k];
  float sel = k >= 0 && k == int(uSel + .5) && uSel > -.5 ? uK : 0.;
  if (k >= 0) N = normalize(N - vec3(uP[k] - p, 0.) * smoothstep(.022, .0, seam) * .9);

  vec3 L = normalize(vec3(uL.x * .5 - .1, .9 + uL.y * .2, .55)), R = reflect(vec3(0., 0., -1.), N);
  float df = max(dot(N, L), 0.);
  vec3 c = vec3(.056, .050, .052) * (.3 + 1.4 * df) + vec3(.62, .64, .68) * env(R) * (.5 + .5 * df);
  c *= 1. - lost * .72;
  c *= 1. + sel * .9;
  c += sel * vec3(.075, .077, .084) * (.6 + .6 * df);
  float dim = smoothstep(1.02, .35, length(p * vec2(1.05, .8) - vec2(0., .06)));
  c *= mix(.12, 1., dim);

  // Eyes: two narrow slits.
  float et = clamp((a - .15) / .4, 0., 1.), ey = .085 + .19 * et;
  float hw = .004 + .024 * sin(3.1416 * min(1., et * .86 + .16));
  float ed = length(vec2(a, p.y) - vec2(.15 + .4 * et, ey));
  float slit = smoothstep(hw + px, hw - px, abs(p.y - ey)) * smoothstep(.15 - px, .15 + px, a) * smoothstep(.55 + px, .55 - px, a);
  float face = clamp(.55 - N.y * .6 + N.z * .25, 0., 1.);
  c += red * (exp(-ed * 8.) * .24 + exp(-ed * 26.) * .34) * uE * face;
  float core = smoothstep(hw, .0, abs(p.y - ey)) * smoothstep(.0, .35, et) * smoothstep(1., .55, et);
  c = mix(c, mix(red * .92, vec3(1., .86, .82), core * .8) * uE, slit);

  // Mouth: 24 slots, one an hour, the last one is now.
  float mw = .43, x = (p.x + mw) / (2. * mw) * 24., f = fract(x);
  int h = clamp(int(floor(x)), 0, 23);
  float my = -.68 + .03 * a / mw, dy = abs(p.y - my);
  float on = step(0., x) * step(x, 24.);
  float pick = h == int(uH + .5) && uH > -.5 ? uV : 0.;
  float mh = .05 - .022 * pow(a / mw, 2.) + pick * .022;
  float rec = smoothstep(mw + .03, mw, a) * smoothstep(mh + .03, mh + .008, dy);
  c *= 1. - rec * .86;
  float bar = on * smoothstep(.33 + px * 24., .33 - px * 24., abs(f - .5)) * smoothstep(mh + px, mh - px, dy);
  float hot = max(0., uHeat[h]);
  vec3 bc = mix(vec3(.34, .33, .35) * (.75 + .35 * (p.y - my) / mh), red, hot);
  if (uHeat[h] < 0.) bc = vec3(.085, .075, .078);
  bc = mix(bc, mix(vec3(.95), vec3(1., .62, .58), hot), pick * .75);
  c = mix(c, bc, bar);
  if (dy < .4) {
    float glow = 0.;
    for (int i = 0; i < 24; i++) {
      float at = ((float(i) + .5) / 12. - 1.) * mw;
      glow = max(glow, max(0., uHeat[i]) * exp(-length(vec2(p.x - at, p.y - my)) * 13.));
    }
    c += red * glow * .2 * face * (1. - bar);
  }

  // Seams between the plates; the lost one's is a wound.
  float s = smoothstep(.0045 + px, .0045 - px * .5, seam) * (1. - slit) * (1. - rec);
  c = mix(c, mix(vec3(.004), red * .75, lost), s * .92);
  c += red * lost * exp(-seam * 34.) * .3 * (1. - rec);

  // Out into the ground, below and, beside the words, at the sides.
  c *= smoothstep(0., uR.y * .12, gl_FragCoord.y);
  if (uF > 0.) c *= smoothstep(0., uR.x * .2, min(gl_FragCoord.x, uR.x - gl_FragCoord.x));
  c = max(c + uG * (1. - dim * .6), uG);
  c += (hash(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) - .5) * .006;
  o = vec4(c, 1.);
}`;
