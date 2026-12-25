import { CHANNEL_FLOOR, LINE_PITCH, R } from './geometry';

const f = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

const HEAD = /* glsl */ `
precision highp float;
precision highp int;
const float TAU = 6.28318530718;
const float R_ARC = ${f(R.arc)};
const float R_CORE = ${f(R.core)};
`;

/**
 * Metal lit by three soft boxes. The boxes are formulas, not textures, so there is nothing to load and
 * nothing to band. Turned rings have scratches that run round the centre; those stretch a reflection along
 * the radius, which gives the bright wedges you see on machined parts.
 */
const METAL = /* glsl */ `
uniform mat3 uRot;
uniform vec3 uEye;
uniform float uPx;
uniform float uPower;
uniform vec3 uSteel;
uniform vec3 uGun;
uniform vec3 uIce;
uniform vec3 uHot;
uniform float uCore;
uniform sampler2D uRing;
uniform vec4 uPulse[8];
uniform vec3 uPulseCol[8];

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float noise(float x) { float i = floor(x), k = fract(x); k = k * k * (3.0 - 2.0 * k); return mix(hash(i), hash(i + 1.0), k); }
float line(float d, float halfWidth) { return clamp((halfWidth - d) / uPx + 0.5, 0.0, 1.0); }

float softBox(vec3 d, vec3 c, vec3 u, vec3 v, vec2 s, float b) {
  float z = dot(d, c);
  if (z < 0.05) return 0.0;
  vec2 p = abs(vec2(dot(d, u), dot(d, v)) / z);
  vec2 e = 1.0 - smoothstep(max(s - b, vec2(0.0)), s + b, p);
  vec2 k = s / max(s, vec2(b));
  return e.x * e.y * k.x * k.y;
}

const vec3 KEY = vec3(-0.5388, 0.6735, 0.5051);

vec3 studio(vec3 d, float b) {
  // Key: a long box, high on the left. Rim: a thin strip, low on the right. The rest is almost dark.
  float key = softBox(d, KEY, vec3(0.7809, 0.6247, 0.0), vec3(-0.3155, 0.3944, -0.8631), vec2(0.80, 0.15), b);
  float rim = softBox(d, vec3(0.8192, -0.3823, 0.4275), vec3(0.4230, 0.9061, 0.0), vec3(-0.3874, 0.1808, 0.9040), vec2(0.9, 0.10), b);
  float top = 0.026 + 0.085 * smoothstep(-0.2, 1.0, d.y) + 0.012 * smoothstep(0.2, 1.0, d.z);
  return vec3(0.93, 0.97, 1.0) * key * 13.0 + mix(vec3(1.0), uIce, 0.35) * rim * 9.0 + vec3(0.82, 0.92, 1.0) * top;
}

/** How much of the key light gets past the rings around a point. */
float keyShadow(vec3 P, vec2 hor, vec2 radial) {
  vec3 L = KEY * uRot;
  float len = length(L.xy);
  float c = dot(L.xy / len, radial);
  float need = mix(hor.y, hor.x, smoothstep(-0.25, 0.25, c)) * max(abs(c), 0.2);
  float have = L.z / len;
  return smoothstep(-0.45, 0.45, have - need);
}

vec3 metal(vec3 P, vec3 N, vec3 along, float turned, float rough, float ao, float shade, vec3 tint) {
  vec3 V = normalize(uEye - P);
  float r = length(P.xy);
  // Turning marks. They fade out before they are thinner than a pixel, so they never shimmer.
  float fine = clamp(0.0022 / uPx - 0.35, 0.0, 1.0);
  float mark = noise(r * 420.0) - 0.5;
  float wide = noise(r * 90.0) - 0.5;
  vec3 radial = cross(along, N);
  vec3 n = normalize(N + (radial * (mark * 0.075 * fine + wide * 0.030) + along * (mark * 0.10 * fine + wide * 0.045)) * turned);
  rough += turned * (wide * 0.05);
  vec3 sharp = vec3(0.0);
  float sum = 0.0;
  for (int i = -3; i <= 3; i++) {
    float k = float(i) / 3.0;
    float w = exp(-k * k * 1.6);
    vec3 m = normalize(n + radial * k * 0.40 * turned);
    sharp += studio(uRot * reflect(-V, m), rough) * w;
    sum += w;
  }
  sharp /= sum;
  vec3 broad = studio(uRot * n, 0.9);
  float nv = clamp(dot(n, V), 0.0, 1.0);
  vec3 F = tint + (vec3(1.0) - tint) * pow(1.0 - nv, 5.0) * 0.6;
  return (F * sharp * mix(0.12, 1.0, shade) + tint * broad * 0.20 * mix(0.3, 1.0, shade)) * ao * uPower;
}

/** Light that the machine itself gives: the tools' lines, the core, and events on their way. */
vec3 ownLight(vec3 P, vec3 N, vec3 tint) {
  float r = length(P.xy);
  vec2 radial = P.xy / max(r, 1e-4);
  vec3 sum = vec3(0.0);
  vec4 ring = texture(uRing, vec2(atan(P.x, P.y) / TAU, 0.25));
  vec4 bar = texture(uRing, vec2(atan(P.x, P.y) / TAU, 0.75));
  float dr = (R_ARC + bar.y) - r;
  float dist = max(abs(dr) - bar.x * 0.7, 0.0);
  vec3 toRing = normalize(vec3(radial * sign(dr) * (dist + 0.004), 0.075 - P.z));
  sum += ring.rgb * (0.25 + 0.75 * max(dot(N, toRing), 0.0)) * 0.00062 / (dist * dist + 0.0011);
  vec3 toCore = normalize(vec3(radial * (R_CORE - 0.02 - r), 0.02 - P.z));
  float dc = length(vec2(r - R_CORE, P.z + 0.06));
  sum += uIce * uCore * (0.12 + 0.88 * max(dot(N, toCore), 0.0)) * 0.0034 / (dc * dc + 0.006);
  for (int i = 0; i < 8; i++) {
    if (uPulse[i].w <= 0.0) continue;
    vec3 d = uPulse[i].xyz - P;
    float q = dot(d, d);
    sum += uPulseCol[i] * uPulse[i].w * max(dot(N, d) / sqrt(q), 0.0) * 0.0020 / (q + 0.0012);
  }
  return sum * (tint * 1.7 + 0.035);
}

float insideBox(vec2 p, vec2 s) {
  vec2 e = clamp((s - abs(p)) / uPx + 0.5, 0.0, 1.0);
  return e.x * e.y;
}
`;

export const BODY_VERT = /* glsl */ `
${HEAD}
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
uniform float uSpin;
in vec3 position;
in vec3 normal;
in vec3 aInfo;
out vec3 vP;
out vec3 vN;
out vec2 vHor;
out vec3 vOwn;
flat out int vPart;
void main() {
  float c = cos(uSpin), s = sin(uSpin);
  mat2 turn = mat2(c, -s, s, c);
  vOwn = position;
  vP = vec3(turn * position.xy, position.z);
  vN = vec3(turn * normal.xy, normal.z);
  vHor = aInfo.xy;
  vPart = int(aInfo.z + 0.5);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
}
`;

export const BODY_FRAG = /* glsl */ `
${HEAD}
${METAL}
uniform sampler2D uPlate;
uniform vec2 uText; // are the letters large enough to read: the scale, the stages
uniform float uScale;
uniform float uAlive;
uniform vec4 uStage[5];
uniform vec3 uStageCol[5];
uniform float uKnown;
uniform vec4 uHit[4];    // events that just reached the core: angle, age 0..1, strength
uniform vec3 uHitCol[4];
in vec3 vP;
in vec3 vN;
in vec2 vHor;
in vec3 vOwn;
flat in int vPart;
out vec4 outColor;

/** A strip of words bent round the ring. Row 0: the scale. Row 1: the stages. */
float words(vec2 q, float row, float mid, float high) {
  float r = length(q);
  float v = (r - mid) / high + 0.5;
  float a = atan(q.x, q.y) / TAU;
  // The angle jumps at the top, so the slopes are given by hand.
  vec2 t = vec2(q.y, -q.x) / (r * r * TAU);
  vec2 dx = vec2(dot(dFdx(q), t), dot(dFdx(q), q) / (r * high * 2.0));
  vec2 dy = vec2(dot(dFdy(q), t), dot(dFdy(q), q) / (r * high * 2.0));
  if (v < 0.02 || v > 0.98) return 0.0;
  return textureGrad(uPlate, vec2(a, (row + v) * 0.5), dx * 0.8, dy * 0.8).r;
}

void main() {
  vec3 N = normalize(vN);
  float r = length(vP.xy);
  vec2 radial = vP.xy / max(r, 1e-4);
  vec3 along = vec3(radial.y, -radial.x, 0.0);
  float a = atan(vP.x, vP.y);
  a += a < 0.0 ? TAU : 0.0;
  vec3 V = normalize(uEye - vP);
  // The view, on the surface: across the radius (x) and along it (y). Used to look down into cuts.
  vec2 slope = vec2(dot(V, along), dot(V.xy, radial)) / max(V.z, 0.2);
  vec2 light = vec2(dot((KEY * uRot), along), dot((KEY * uRot).xy, radial));

  float o = atan(vHor.x), i = atan(vHor.y);
  float ao = 1.0 - 0.5 * (sin(o) * sin(o) + sin(i) * sin(i));
  if (abs(N.z) < 0.4) {
    float side = dot(N.xy, radial) > 0.0 ? o : i;
    ao = 0.75 * (1.0 - 0.9 * sin(side));
  }
  float shade = keyShadow(vP, vHor, radial);
  float turned = N.z > 0.6 ? 1.0 : 0.25;
  float rough = 0.20;
  vec3 tint = uGun;
  float cut = 0.0;
  float lip = 0.0;
  vec3 glow = vec3(0.0);

  if (vPart == 1) {
    // The numbers stand in a blackened track, so no reflection can wash them out.
    float track = clamp((r - 0.9575) / uPx + 0.5, 0.0, 1.0) * clamp((0.9875 - r) / uPx + 0.5, 0.0, 1.0);
    tint = uGun * mix(1.25, 0.11, track);
    lip = line(abs(r - (light.y > 0.0 ? 0.9575 : 0.9875)), 0.0008) * 0.8;
    float whole = uScale > 0.0 ? uScale : TAU;
    float unit = whole / 100.0;
    float n = floor(a / unit + 0.5);
    if (n <= 100.0) {
      float big = mod(n, 10.0) < 0.5 ? 1.0 : 0.0;
      float half5 = mod(n, 5.0) < 0.5 ? 1.0 : 0.0;
      float d = (a - n * unit) * r;
      float to = 0.9485 + 0.0040 * half5 + 0.0065 * big;
      float w = 0.00115 + 0.0007 * big;
      float ends = clamp((r - 0.937) / uPx + 0.5, 0.0, 1.0) * clamp((to - r) / uPx + 0.5, 0.0, 1.0);
      cut = line(abs(d), w) * ends;
      lip = max(lip, line(abs(d + light.x * 0.0022), w) * ends * (1.0 - cut));
    }
    if (uScale > 0.0) {
      float t = words(vP.xy, 0.0, ${f(R.scaleText)}, 0.05) * uText.x;
      float t2 = words(vP.xy + (KEY * uRot).xy * 0.0016, 0.0, ${f(R.scaleText)}, 0.05) * uText.x;
      glow += uSteel * (t * 1.4 + cut * 0.4);
      cut = max(cut, t);
      lip = max(lip, t2 * (1.0 - t));
    }
  } else if (vPart == 2) {
    // The channel under the tools: contact shadow, and the shadow a bar throws from the key light.
    tint = uGun * 0.62;
    rough = 0.34;
    vec4 bar = texture(uRing, vec2(a / TAU, 0.75));
    float d = abs(r - R_ARC - bar.y) - bar.x;
    ao *= 1.0 - 0.80 * bar.z * exp(-max(d, 0.0) / 0.016);
    vec2 back = vP.xy + (KEY * uRot).xy * 0.085;
    vec4 thrown = texture(uRing, vec2(atan(back.x, back.y) / TAU, 0.75));
    float dd = abs(length(back) - R_ARC - thrown.y) - thrown.x;
    shade *= 1.0 - 0.85 * thrown.z * (1.0 - smoothstep(-0.012, 0.016, dd));
  } else if (vPart == 3) {
    tint = uGun * 1.15;
    // Twelve screws hold the inner rings to the body.
    float k = floor(a / TAU * 12.0) + 0.5;
    float ca = k * TAU / 12.0;
    vec2 q = vec2((a - ca) * r, r - 0.716);
    float ql = length(q);
    float hole = line(ql, 0.0105);
    float head = line(ql, 0.0085);
    float turn = hash(k) * TAU;
    float slot = line(abs(dot(q, vec2(cos(turn), sin(turn)))), 0.0013) * head;
    cut = max((hole - head) * 0.9, slot);
    N = normalize(N + vec3(radial * q.y + along.xy * q.x, 0.0) * 26.0 * (head - slot) * smoothstep(0.004, 0.0085, ql));
    turned = mix(turned, 0.3, hole);
  } else if (vPart == 4) {
    tint = uGun * mix(0.80, 0.30, smoothstep(0.036, 0.022, abs(r - ${f(R.stageText)})));
    // Five stages, each with 18 pockets. A long mark is ten requests, a short one is one.
    float sector = TAU / 5.0;
    float at = a + sector * 0.5;
    float s = floor(at / sector);
    int which = int(mod(s, 5.0));
    float la = (at - s * sector) - sector * 0.5;
    float pitch = 0.0605;
    float slot = floor(la / pitch + 9.0);
    // A thin cut divides the stages.
    float edge = (sector * 0.5 - abs(la)) * r;
    float wall = line(abs(edge), 0.0014) * line(abs(r - 0.575), 0.066);
    cut = wall;
    lip = line(abs(edge - 0.0026), 0.0010) * line(abs(r - 0.575), 0.066) * 0.7;
    if (slot >= 0.0 && slot < 18.0) {
      vec4 st = uStage[which];
      vec3 col = uStageCol[which];
      float tens = st.x, lit = st.x + st.y;
      bool isTen = slot < tens;
      bool on = slot < lit;
      vec2 size = isTen ? vec2(0.0122, 0.0265) : vec2(0.0092, 0.0135);
      vec2 p = vec2((la - (slot - 8.5) * pitch) * r, r - (isTen ? 0.607 : 0.620));
      float in0 = insideBox(p, size);
      vec2 q = p - slope * 0.011;
      float in1 = insideBox(q, size - 0.0012) * in0;
      float mask = in1;
      float kind = st.z;
      if (kind < 0.5) mask *= 1.0 - insideBox(q, size - 0.0050);            // waiting: an empty frame
      else if (kind < 1.5) mask *= 1.0;                                      // running: full
      else if (kind < 2.5) mask *= clamp((q.x * 0.9 - q.y * 0.45) / uPx + 0.5, 0.0, 1.0); // checking: cut in half
      else if (kind < 3.5) mask *= clamp((abs(q.x) * 1.5 + 0.004 - (q.y - size.y + 0.0125)) / uPx + 0.5, 0.0, 1.0); // needs you: a notch
      float fall = 0.80 + 0.20 * (1.0 - dot(q / size, q / size) * 0.5);
      float empty = uKnown > 0.5 ? 1.0 : 0.0;
      if (!on && empty < 0.5) {
        // Not read: a small dot, not an empty pocket. Empty would say zero.
        in0 = line(length(p), 0.0032);
        in1 = in0;
      }
      cut = max(cut, in0 * (on ? 0.96 : 0.86));
      lip = max(lip, insideBox(p + light * 0.0030, size) * (1.0 - in0) * (on || empty > 0.5 ? 0.9 : 0.0));
      if (on) glow += col * (mask * fall * st.w + (in0 - in1) * st.w * 0.22 + in1 * (1.0 - mask) * 0.05);
    }
    float t = words(vP.xy, 1.0, ${f(R.stageText)}, 0.062) * uText.y;
    vec4 st = uStage[which];
    float strong = (st.x + st.y) > 0.0 ? 1.0 : 0.70;
    cut = max(cut, t);
    vec3 ink = st.z > 2.5 && st.z < 3.5 && strong > 0.9 ? uStageCol[which] * 0.85 : uSteel * 1.35;
    glow += ink * t * strong;
  } else if (vPart == 5) {
    tint = uGun * 1.1;
    float oa = atan(vOwn.x, vOwn.y) + TAU * 0.5;
    float k = floor(oa / TAU * 60.0);
    float la = (oa / TAU * 60.0 - k - 0.5) * TAU / 60.0 * r;
    vec2 p = vec2(la, r - 0.4405);
    vec2 size = mod(k, 5.0) < 0.5 ? vec2(0.0046, 0.0165) : vec2(0.0046, 0.0095);
    float in0 = insideBox(p, size);
    cut = in0 * 0.95;
    lip = insideBox(p + light * 0.0026, size) * (1.0 - in0);
    if (k < 0.5) glow += uIce * insideBox(p - slope * 0.006, size - 0.001) * in0 * min(uCore, 1.0) * 0.9;
  } else if (vPart == 6) {
    tint = uSteel * 0.62;
    rough = 0.22;
    cut = line(abs(r - 0.3725), 0.0011) + line(abs(r - 0.3265), 0.0009);
    lip = line(abs(r - 0.3725 + light.y * 0.0020), 0.0010);
  } else if (vPart == 7) {
    // The well. One bright bar for each run alive, under the edge of the collar.
    tint = uGun * 0.50;
    rough = 0.36;
    float bars = max(uAlive, 1.0);
    float ba = fract(a / TAU * bars + 0.5) - 0.5;
    // Past 60 the gaps would close up, so the ring is drawn whole; the number says how many.
    float open1 = uAlive < 60.5 ? line(0.0095 - (0.5 - abs(ba)) * TAU / bars * r, 0.0) : 1.0;
    float any = step(0.5, uAlive);
    float band = line(abs(r - 0.2735), 0.0045);
    glow += mix(uIce, uHot, 0.55) * band * open1 * any * uCore * 2.6;
    float wash = exp(-max(0.262 - r, 0.0) / 0.036) * smoothstep(0.2705, 0.258, r);
    glow += uIce * (0.35 + 0.65 * open1) * wash * uCore * 0.048 * (0.8 + 0.4 * noise(r * 300.0));
    // An event lands: the lamps flare where it came in, and a swell runs inward and round the well.
    for (int h = 0; h < 4; h++) {
      float age = uHit[h].y;
      float force = uHit[h].z * (1.0 - age) * (1.0 - age);
      if (force <= 0.0) continue;
      float da = abs(mod(a - uHit[h].x + TAU * 0.5, TAU) - TAU * 0.5);
      float wide = mix(0.22, 2.4, age);
      float near = exp(-da * da / (wide * wide));
      float swell = (r - mix(0.262, 0.150, age)) / mix(0.010, 0.026, age);
      glow += uHitCol[h] * near * force * (band * mix(0.35, 1.0, open1) * 3.2 + wash * 0.62 + exp(-swell * swell) * 0.46 * smoothstep(0.13, 0.20, r));
    }
    float n = floor(a / TAU * 60.0 + 0.5);
    float d = (a - n * TAU / 60.0) * r;
    float big = mod(n, 5.0) < 0.5 ? 1.0 : 0.0;
    float tick = line(abs(d), 0.0009) * line(abs(r - 0.240 + 0.004 * big), 0.0035 + 0.004 * big);
    glow += uSteel * tick * (0.10 + 0.22 * min(uCore, 1.0));
    ao *= 0.55 + 0.45 * smoothstep(0.0, 0.26, r);
    shade *= 0.35;
  } else if (vPart == 8) {
    tint = uGun * 0.35;
    rough = 0.45;
    ao *= 0.6;
  } else {
    turned = 0.35;
    tint = uGun * 1.25;
    if (r > 0.9995) {
      // Flutes on the outer edge, like a hand wheel. Every tenth place is left flat.
      float k = a / TAU * 200.0;
      float flute = sin(k * TAU) * step(1.5, mod(k + 0.5, 20.0));
      N = normalize(N + along * flute * 0.75 * smoothstep(-0.165, -0.150, vP.z) * smoothstep(0.046, 0.034, vP.z));
    }
  }

  vec3 col = metal(vP, N, along, turned, rough, ao, shade, tint);
  col += ownLight(vP, N, tint) * mix(0.55, 1.0, ao);
  col *= (1.0 - 0.90 * clamp(cut, 0.0, 1.0));
  col += lip * (tint * 0.55 + 0.03) * uPower * mix(0.3, 1.0, shade);
  outColor = vec4(col + glow, 1.0);
}
`;

export const ARC_VERT = /* glsl */ `
${HEAD}
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
in vec4 aBar;
in vec3 normal;
in float aAlong;
in vec4 iA; // from, to, half size, lift
in vec4 iB; // V cut at each end, tooth size at each end
in vec4 iC; // runs, light, tone, drift
in vec3 iD; // chosen, broken end (0 none, 1 from, 2 to), seed
out vec3 vP;
out vec3 vN;
out vec3 vAcross; // -1..1 across, half size, runs
out vec2 vEnds;   // distance to each end
flat out vec4 vTone; // light, tone, chosen, broken end
out float vUp;
float tooth(float v, float seed) { return fract(sin(floor(v * 10.0 + 0.5) * 12.9898 + seed) * 43758.5453) * 2.0 - 1.0; }
void main() {
  float bevel = 0.0052;
  float v = aBar.x * 0.5 + 0.5;
  float across = aBar.x * (iA.z - aBar.y * bevel);
  float r0 = R_ARC + across;
  float j = tooth(v, iD.z);
  float a = mix(iA.x + (iB.x * v + iB.z * j) / r0, iA.y - (iB.y * v + iB.w * j) / r0, aAlong);
  float loose = iD.y > 1.5 ? aAlong : (iD.y > 0.5 ? 1.0 - aAlong : 0.0);
  loose *= loose;
  float r = r0 + iC.w * loose;
  float top = 0.030 + iA.w + abs(iC.w) * 0.55 * loose;
  float z = mix(${f(CHANNEL_FLOOR)}, top - aBar.w * bevel, aBar.z);
  vec2 radial = vec2(sin(a), cos(a));
  vec2 along = vec2(radial.y, -radial.x);
  vP = vec3(radial * r, z);
  vN = vec3(radial * normal.x + along * normal.z, normal.y);
  vAcross = vec3(across, iA.z, iC.x);
  float len = (iA.y - iA.x) * R_ARC;
  vEnds = vec2(aAlong, 1.0 - aAlong) * len;
  vTone = vec4(iC.y, iC.z, iD.x, iD.y);
  vUp = aBar.z;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.0);
}
`;

export const ARC_FRAG = /* glsl */ `
${HEAD}
${METAL}
uniform vec3 uTone[6];
uniform float uDim;
in vec3 vP;
in vec3 vN;
in vec3 vAcross;
in vec2 vEnds;
flat in vec4 vTone;
in float vUp;
out vec4 outColor;
void main() {
  vec3 N = normalize(vN);
  float r = length(vP.xy);
  vec2 radial = vP.xy / r;
  vec3 along = vec3(radial.y, -radial.x, 0.0);
  vec3 V = normalize(uEye - vP);
  bool face = N.z > 0.9;
  float end = min(vEnds.x, vEnds.y);
  float brokenAt = vTone.w > 1.5 ? vEnds.y : (vTone.w > 0.5 ? vEnds.x : 9.0);
  float whole = vTone.w > 1.5 ? vEnds.x : (vTone.w > 0.5 ? vEnds.y : end);
  float ao = mix(0.22, 1.0, smoothstep(0.1, 0.95, vUp));
  vec2 hor = vec2(0.35, 0.05);
  float shade = keyShadow(vP, hor, radial) * mix(0.25, 1.0, vUp);
  // A bevel on the two ends, so a bar ends in a bright edge like its long sides.
  if (face && whole < 0.0055) N = normalize(N + along * (vEnds.x < vEnds.y ? -0.8 : 0.8));
  int tone = int(vTone.y + 0.5);
  // An idle tool has no light of its own, so its metal is paler: its length must still be easy to read.
  vec3 tint = uGun * (vTone.z > 0.5 ? 2.4 : (tone == 4 ? 2.5 : 1.45));
  vec3 col = metal(vP, N, along, face ? 1.0 : 0.3, 0.24, ao, shade, tint);
  col += ownLight(vP, N, tint) * 0.22 * ao;
  if (face) {
    float runs = vAcross.z;
    float n = max(floor(runs + 0.5), 1.0);
    float slope = dot(V.xy, radial) / max(V.z, 0.2);
    float y = vAcross.x;
    float pitch = ${f(LINE_PITCH)};
    float k = clamp(floor(y / pitch + n * 0.5), 0.0, n - 1.0);
    float d = y - (k - (n - 1.0) * 0.5) * pitch;
    float w = runs > 0.5 ? 0.0039 : 0.0018;
    float inset = clamp((whole - 0.0135) / uPx + 0.5, 0.0, 1.0);
    float grip = line(abs(d), w) * inset;
    float floorAt = line(abs(d - slope * 0.0045), w - 0.0006) * grip;
    float lit = runs > 0.5 ? 1.0 : 0.0;
    float lipY = dot((KEY * uRot).xy, radial);
    float lip = line(abs(d + lipY * 0.0022), w) * inset * (1.0 - grip);
    col *= 1.0 - 0.93 * grip;
    col += lip * tint * 0.35 * uPower * shade;
    vec3 c = uTone[tone];
    float dim = vTone.z > 0.5 ? 1.0 : uDim;
    float power = vTone.x * dim;
    if (tone == 3) power *= 0.30 + 0.70 * smoothstep(0.35, 0.0, brokenAt);
    float round1 = 1.0 - 0.45 * pow(abs(d) / w, 2.0);
    col += c * lit * (floorAt * round1 + (grip - floorAt) * 0.18) * power;
  }
  if (brokenAt < 1.0) {
    // The torn end is hot, and cools into the metal.
    float heat = exp(-brokenAt / 0.020);
    float tear = exp(-brokenAt / 0.0045);
    col = mix(col, uTone[3] * (face ? 0.55 : 1.25) * vTone.x, clamp(heat * 0.55 + tear * 0.6, 0.0, 1.0) * (abs(N.z) < 0.3 && !face ? 0.9 : 0.75));
  }
  outColor = vec4(col, 1.0);
}
`;

/** Flat drawing on and over the channel: outlines, marks and brackets. */
export const PLATE_VERT = /* glsl */ `
${HEAD}
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec4 iA; // middle angle, half angle, half height, z
in vec4 iB; // kind, tone, light, radius
out vec2 vQ;
flat out vec2 vSize;
flat out vec3 vKind;
flat out float vTurn;
void main() {
  float pad = 0.012;
  float half1 = iA.y + pad / iB.w;
  float a = iA.x + position.x * half1;
  float r = iB.w + position.y * (iA.z + pad);
  vQ = vec2(position.x * half1 * iB.w, position.y * (iA.z + pad));
  vSize = vec2(iA.y * iB.w, iA.z);
  vKind = iB.xyz;
  vTurn = iA.x;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(sin(a) * r, cos(a) * r, iA.w, 1.0);
}
`;

export const PLATE_FRAG = /* glsl */ `
${HEAD}
uniform float uPx;
uniform vec3 uTone[6];
in vec2 vQ;
flat in vec2 vSize;
flat in vec3 vKind;
flat in float vTurn;
out vec4 outColor;
float line(float d, float halfWidth) { return clamp((halfWidth - d) / uPx + 0.5, 0.0, 1.0); }
void main() {
  int kind = int(vKind.x + 0.5);
  vec2 p = abs(vQ);
  vec2 d = p - vSize;
  float box = max(d.x, d.y);
  float w = max(0.0021, uPx * 0.75);
  float m = 0.0;
  if (kind == 0) {
    // Signed out: a dashed outline. The dashes are centred, so both ends look the same.
    float walk = d.x > d.y ? vQ.y : vQ.x;
    float span = d.x > d.y ? vSize.y * 2.0 : vSize.x * 2.0;
    float n = max(1.0, floor(span / 0.030 + 0.5));
    float cell = abs(fract(walk / span * n) - 0.5) * span / n;
    float dash = mod(n, 2.0) < 0.5 ? cell : span / n * 0.5 - cell;
    m = line(abs(box + w), w) * clamp((dash - span / n * 0.18) / uPx + 0.5, 0.0, 1.0);
    m = max(m, line(max(vSize.x - p.x, vSize.y - p.y) - 0.009, 0.0) * line(abs(box + w), w));
  } else if (kind == 1) {
    // Not known: a row of dots. It has a place, but no size to read.
    float n = max(2.0, floor(vSize.x * 2.0 / 0.024));
    float cell = (fract((vQ.x / (vSize.x * 2.0) + 0.5) * n) - 0.5) * vSize.x * 2.0 / n;
    m = line(length(vec2(cell, vQ.y)), 0.0030) * step(d.x, 0.0);
  } else if (kind == 2) {
    // Chosen: brackets.
    float arm = min(0.030, vSize.x * 0.7);
    m = line(abs(box + w), w) * step(vSize.x - arm, p.x);
  } else {
    // Needs the owner: a filled diamond in the notch.
    // Upright on the screen at any place on the ring, or it would look like a square on the diagonals.
    vec2 q = abs(mat2(cos(vTurn), -sin(vTurn), sin(vTurn), cos(vTurn)) * vQ);
    m = line((q.x + q.y) * 0.7071, vSize.y * 0.7071);
  }
  outColor = vec4(uTone[int(vKind.y + 0.5)] * vKind.z * m, m);
}
`;

export const PULSE_VERT = /* glsl */ `
${HEAD}
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
in vec4 iA; // angle, radius of the head, length, light
in vec2 iB; // kind, tone
out vec2 vQ;
flat out vec4 vA;
flat out vec2 vB;
void main() {
  vec2 radial = vec2(sin(iA.x), cos(iA.x));
  vec2 along = vec2(radial.y, -radial.x);
  // y: 0 at the head, 1 at the end of the tail. x: across, wide enough for the soft edge.
  float y = mix(-0.16, 1.0, position.y * 0.5 + 0.5);
  vQ = vec2(position.x, y);
  vA = iA;
  vB = iB;
  vec2 p = radial * (iA.y + y * iA.z) + along * position.x * 0.030;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.085, 1.0);
}
`;

export const PULSE_FRAG = /* glsl */ `
${HEAD}
uniform vec3 uTone[6];
in vec2 vQ;
flat in vec4 vA;
flat in vec2 vB;
out vec4 outColor;
void main() {
  float x = vQ.x * 0.030;
  float y = vQ.y * vA.z;
  float tail = smoothstep(1.0, 0.0, vQ.y) * step(0.0, y);
  tail *= tail;
  int kind = int(vB.x + 0.5);
  // failed: a broken trail. done: a double trail. waiting: a diamond head.
  if (kind == 3) tail *= smoothstep(0.35, 0.5, abs(fract(y / 0.026) - 0.5) * 2.0);
  float off = kind == 1 ? abs(abs(x) - 0.0042) : abs(x);
  float core = exp(-off * off / 0.0000050) * tail;
  float head = kind == 2 ? 1.0 - smoothstep(0.0085, 0.0105, abs(x) + abs(y)) : exp(-(x * x + y * y) / 0.000028);
  float air = exp(-(x * x) / 0.00012) * tail * 0.10 + exp(-(x * x + y * y) / 0.00016) * 0.16;
  vec3 c = uTone[int(vB.y + 0.5)];
  outColor = vec4(c * (core * 1.5 + head * 3.4 + air) * vA.w, 0.0);
}
`;

/** The number and the word in the well. */
export const FACE_VERT = /* glsl */ `
${HEAD}
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position.x * 0.25, position.y * 0.1875, -0.020, 1.0);
}
`;

export const FACE_FRAG = /* glsl */ `
${HEAD}
uniform sampler2D uFace;
uniform vec3 uCount;
uniform vec3 uWord;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec4 t = texture(uFace, vUv, -0.6);
  vec3 c = uCount * t.r + uWord * t.g;
  float m = clamp(t.r + t.g, 0.0, 1.0);
  outColor = vec4(c, m);
}
`;

export const SCREEN_VERT = /* glsl */ `
${HEAD}
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Half size down, 13 samples. The first step also holds back single very bright pixels, so nothing twinkles. */
export const DOWN_FRAG = /* glsl */ `
${HEAD}
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uFirst;
in vec2 vUv;
out vec4 outColor;
vec3 at(float x, float y) { return texture(uFrom, vUv + vec2(x, y) * uTexel).rgb; }
vec3 bright(vec3 c) {
  if (uFirst < 0.5) return c;
  float m = max(c.r, max(c.g, c.b));
  float k = clamp(m - 0.62, 0.0, 0.76);
  c *= max(k * k / 1.52, m - 1.0) / max(m, 1e-4);
  return c / (1.0 + max(c.r, max(c.g, c.b)) * 0.22);
}
void main() {
  vec3 c = bright((at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.25) * 0.5;
  vec3 m = at(0.0, 0.0);
  c += bright((at(-2.0, -2.0) + at(-2.0, 0.0) + at(0.0, -2.0) + m) * 0.25) * 0.125;
  c += bright((at(2.0, -2.0) + at(2.0, 0.0) + at(0.0, -2.0) + m) * 0.25) * 0.125;
  c += bright((at(-2.0, 2.0) + at(-2.0, 0.0) + at(0.0, 2.0) + m) * 0.25) * 0.125;
  c += bright((at(2.0, 2.0) + at(2.0, 0.0) + at(0.0, 2.0) + m) * 0.25) * 0.125;
  outColor = vec4(c, 1.0);
}
`;

/** Puts a finished tile in its place, pixel for pixel. */
export const COPY_FRAG = /* glsl */ `
${HEAD}
uniform sampler2D uFrom;
in vec2 vUv;
out vec4 outColor;
void main() { outColor = texture(uFrom, vUv); }
`;

export const UP_FRAG = /* glsl */ `
${HEAD}
uniform sampler2D uFrom;
uniform vec2 uTexel;
uniform float uGain;
in vec2 vUv;
out vec4 outColor;
vec3 at(float x, float y) { return texture(uFrom, vUv + vec2(x, y) * uTexel).rgb; }
void main() {
  vec3 c = at(0.0, 0.0) * 4.0;
  c += (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 2.0;
  c += at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0);
  outColor = vec4(c / 16.0 * uGain, 0.0);
}
`;

export const FINAL_FRAG = /* glsl */ `
${HEAD}
uniform sampler2D uFrom;
uniform sampler2D uBloom;
uniform vec3 uGround;
uniform float uStrength;
in vec2 vUv;
out vec4 outColor;
/** Colours stay exact below 0.76. Above it they roll off, and only the very bright lose their colour. */
vec3 roll(vec3 c) {
  float m = max(c.r, max(c.g, c.b));
  if (m < 0.76) return c;
  float d = 0.24;
  float to = 1.0 - d * d / (m + d - 0.76);
  c *= to / m;
  return mix(vec3(to), c, 1.0 / (0.10 * (m - to) + 1.0));
}
vec3 encode(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec4 s = texture(uFrom, vUv);
  // Bloom fades before the edge of the canvas, so the canvas has no visible square.
  float in1 = smoothstep(1.0, 0.86, length(vUv * 2.0 - 1.0));
  vec3 light = s.rgb + texture(uBloom, vUv).rgb * uStrength * in1;
  // The ground is not light: it must match the panel around the canvas exactly.
  vec3 c = min(roll(light) + uGround * (1.0 - s.a), vec3(1.0));
  // Half a step of still noise hides the steps of an 8-bit screen in the dark falloff.
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  outColor = vec4(encode(c) + n / 255.0 * step(1e-4, abs(s.a) + light.g), 1.0);
}
`;
