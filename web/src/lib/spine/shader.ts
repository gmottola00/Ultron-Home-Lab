export const VERTEX = `#version 300 es
in vec3 p, n;
uniform vec2 uSize;         // canvas in css pixels
uniform vec3 uAt, uScale;   // where the piece sits, and its own proportions
uniform vec3 uView;         // x, y the eye looks at; size of the vertebra
uniform vec4 uRib;          // length, thickness, side (-1 left), reach; length 0 for any other piece
uniform float uTilt, uTurn;
out vec3 P, N, Q;

const float FAR = 900.;     // distance of the point of view

void main() {
  vec3 q, m;
  if (uRib.x > 0.) {
    // A strip in (along, around), bent back and down, thinner towards a round tip.
    float len = uRib.x, x = p.x * len, f = x / uRib.w;
    float t = uRib.y * mix(1., .62, p.x) * sqrt(max(0., 1. - pow(max(0., (x - len + 5.) / 5.), 2.)));
    vec3 along = normalize(vec3(1., 28. * f / uRib.w, -100. * f / uRib.w));
    vec3 up = normalize(cross(vec3(0., 0., 1.), along)), out_ = cross(along, up);
    float c = cos(p.y), k = sin(p.y);
    vec2 e = vec2(sign(c) * pow(abs(c), .7), sign(k) * pow(abs(k), .7));
    q = vec3(34. + x, 14. * f * f, 4. - 50. * f * f) + up * e.x * t + out_ * e.y * t * .62;
    m = normalize(up * c + out_ * k * 1.5);
    q.x *= uRib.z;
    m.x *= uRib.z;
  } else {
    q = p * uScale;
    m = normalize(n / uScale);
  }
  Q = q;
  float a = cos(uTurn), b = sin(uTurn);
  q = vec3(q.x * a + q.z * b, q.y, q.z * a - q.x * b);
  m = vec3(m.x * a + m.z * b, m.y, m.z * a - m.x * b);
  a = cos(uTilt); b = sin(uTilt);
  q.xy = vec2(q.x * a - q.y * b, q.x * b + q.y * a);
  m.xy = vec2(m.x * a - m.y * b, m.x * b + m.y * a);
  q = q * uView.z + uAt;
  P = q;
  N = m;
  // y goes down, z comes towards you. A point at z = 0 lands exactly on its css pixel.
  vec2 v = uView.xy + (q.xy - uView.xy) / (1. - q.z / FAR);
  gl_Position = vec4(v.x / uSize.x * 2. - 1., 1. - v.y / uSize.y * 2., -q.z / FAR, 1.);
}`;

export const FRAGMENT = `#version 300 es
precision highp float;
in vec3 P, N, Q;
uniform vec3 uAt, uView;
uniform vec4 uRib;
uniform vec4 uWound[3];     // x, y, strength, reach of the red light where an app slipped out
uniform vec2 uLight;        // how much it is lifted towards the light; how alive the cord is
uniform float uKind;        // 0 steel, 1 dark rod, 2 the cord
uniform float uLean;        // where the lamp leans, -1 to 1
uniform vec4 uFade;         // from, full, full, gone: the ends sink into the ground
out vec4 o;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * .1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main() {
  vec3 n = normalize(N), red = vec3(1., .105, .13), c;
  if (uKind > 1.5) {
    float w = .12;
    for (int i = 0; i < 3; i++) w = max(w, uWound[i].z * exp(-pow((P.y - uWound[i].y) / (uWound[i].w * 2.), 2.)));
    c = mix(red * vec3(.22, .12, .12), mix(red * .62, vec3(1., .5, .46), w), pow(max(0., n.z), 2.5)) * (.55 + .75 * w) * uLight.y;
  } else {
    // Brushed around the vertebra and along the rib.
    float g = uRib.x > 0. ? noise(vec2(Q.x * .12, Q.y * 5.)) : noise(vec2(Q.x * .12 + Q.z * .12, Q.y * 4.));
    n = normalize(n + vec3(0., (g - .5) * .16, 0.));
    vec3 r = reflect(-normalize(vec3((uView.xy - P.xy) * .0011, 1.)), n);
    float up = -r.y;
    // A dark studio: one long lamp above, a faint one at each side.
    float env = 1.25 * smoothstep(.16, .5, up) * smoothstep(1.02, .74, up)
      + .34 * smoothstep(.62, .9, -r.x + uLean * .35) * smoothstep(1., .94, -r.x)
      + .20 * smoothstep(.62, .9, r.x + uLean * .35) + .06 * smoothstep(.3, .9, -up);
    float df = max(0., dot(n, normalize(vec3(uLean * .4, -.85, .55))));
    c = vec3(.060, .053, .055) * (.25 + 1.3 * df) + vec3(.70, .72, .76) * env * (.5 + .5 * df) * (.86 + .28 * g);
    if (uKind > .5) c *= .38;
    if (uRib.x > 0.) {
      c *= mix(.35, 1., smoothstep(0., 16., Q.x * uRib.z - 34.));
      c *= mix(1.35, .7, smoothstep(0., 50., -P.z / uView.z));
    } else if (uKind < .5) {
      // Two machined grooves, and darker where it turns away.
      c *= mix(.25, 1., smoothstep(.4, 1.4, min(abs(Q.y + 15.5), abs(Q.y - 17.5))));
      c *= mix(.55, 1., smoothstep(-6., 14., Q.z));
    }
    c *= 1. + uLight.x * .7;
    c += uLight.x * vec3(.03, .031, .034);
    // The cord lights what faces a gap.
    c += red * .055 * uLight.y * exp(-abs(P.x - uAt.x) / (12. * uView.z)) * smoothstep(.3, .9, abs(n.y));
    for (int i = 0; i < 3; i++) {
      vec3 d = vec3(uWound[i].xy, 6.) - P;
      float l = length(d);
      c += red * uWound[i].z * exp(-l / uWound[i].w) * (.03 + max(0., dot(n, d / max(l, 1.))) * 1.7);
    }
  }
  float a = smoothstep(uFade.x, uFade.y, P.y) * smoothstep(uFade.w, uFade.z, P.y);
  o = vec4(min(c, 1.) * a, a);
}`;
