/* GLSL for the avatar. All colours arrive as uniforms read from the design tokens, in linear light. */

/** Shared by every part that moves with her: the opening skull, the turn of the head, breath. */
const BODY = /* glsl */ `
precision highp float;
precision highp int;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform vec3 cameraPosition;
uniform mat3 uHead;
uniform vec3 uShift;
uniform float uBreath;
uniform float uOpen;
const vec3 PIVOT = vec3(0.0, -0.78, -0.22);

/** Which piece of the skull a point belongs to: 0 head, 1 and 2 the side plates, 3 the crown with the knot. */
int plateOf(vec3 p) {
  if (p.y - 0.655 - 0.47 * p.z < 0.0) return 0;
  if (p.z < 0.02 - 0.12 * abs(p.x)) return 3;
  return p.x < 0.0 ? 1 : 2;
}
/** Distance to the nearest cut. */
float seamOf(vec3 p) {
  float cut = abs(p.y - 0.655 - 0.47 * p.z) * 0.905;
  if (p.y - 0.655 - 0.47 * p.z > 0.0) {
    float across = abs(p.z - 0.02 + 0.12 * abs(p.x));
    cut = min(cut, across);
    if (p.z > 0.02 - 0.12 * abs(p.x)) cut = min(cut, abs(p.x));
  }
  return cut;
}
void openSkull(int plate, inout vec3 p, inout vec3 n) {
  if (plate == 0 || uOpen < 0.001) return;
  if (plate == 3) {
    p += vec3(0.0, 0.20, -0.16) * uOpen;
    return;
  }
  float s = plate == 1 ? -1.0 : 1.0;
  float a = -s * 0.30 * uOpen;
  mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a));
  vec2 hinge = vec2(s * 0.62, 0.62);
  p.xy = hinge + r * (p.xy - hinge);
  n.xy = r * n.xy;
  p += vec3(s * 0.10, 0.10, 0.03) * uOpen;
}
void pose(float headShare, inout vec3 p, inout vec3 n) {
  float w = headShare * smoothstep(-1.12, -0.62, p.y);
  p = mix(p, PIVOT + uHead * (p - PIVOT), w);
  n = normalize(mix(n, uHead * n, w));
  // Breath: the chest fills forward, the shoulders rise and part a little, the collar rides on them, the head follows late.
  float chest = smoothstep(-0.85, -1.5, p.y);
  float shoulder = smoothstep(0.35, 0.95, abs(p.x)) * chest;
  p += vec3(0.008 * sign(p.x) * shoulder, 0.005 + 0.011 * chest + 0.012 * shoulder, 0.014 * chest) * uBreath;
  p += uShift * (0.45 + 0.55 * w);
}
`;

/** Where she comes apart. The bits, the solid and the collar must agree on it, so it is written once. */
const APART = /* glsl */ `
/** Lower edge of the picture. She has dissolved before it at every size, so nothing is ever cut off. */
uniform float uFloor;
float hash1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wave(vec3 p) {
  return 0.5 + 0.25 * sin(p.y * 9.0 + 2.2 * sin(p.z * 7.0)) + 0.25 * sin(p.z * 13.0 + p.y * 5.0 + 1.7 * sin(p.x * 9.0));
}
/** 0..1: how far her left side has opened into bits. Temple, edge of the cheek and jaw; never the features. */
float apart(vec3 p) {
  float edge = p.x + 0.16 * (wave(p) - 0.5) + 0.20 * smoothstep(-0.20, -0.66, p.y) + 0.05 * smoothstep(0.30, 0.62, p.y);
  float m = smoothstep(0.44, 0.70, edge);
  m *= smoothstep(-0.86, -0.60, p.y) * (1.0 - smoothstep(0.66, 0.84, p.y));
  // The ear keeps its shape.
  return m * smoothstep(-0.10, 0.22, p.z);
}
/** Height at which the shoulders and the collar let go, column by column. x: height, y: a number of that column. */
vec2 letGo(vec3 p, bool collar) {
  if (collar) {
    float lane = hash1(vec2(floor(atan(p.x, p.z + 0.12) * 17.0), 3.0));
    return vec2(mix(-1.27, -1.03, lane * lane) + 0.20 * (uFloor + 1.87), lane);
  }
  vec2 cell = floor(p.xz / 0.052);
  float lane = hash1(cell);
  return vec2(-1.20 + 0.36 * (uFloor + 1.87) - 0.30 * smoothstep(0.28, 1.15, abs(p.x)) - 0.30 * lane, lane);
}
`;

const MORPH = /* glsl */ `
uniform highp sampler2D uMorph;
uniform int uRows;
uniform float uScale[9];
uniform float uShape[9];
vec3 morph(int id) {
  vec3 d = vec3(0.0);
  for (int k = 0; k < 9; k++) {
    if (abs(uShape[k]) > 0.001) {
      vec3 v = texelFetch(uMorph, ivec2(id & 2047, (id >> 11) + k * uRows), 0).xyz;
      d += uShape[k] * uScale[k] * (floor(v * 255.0 + 0.5) - 128.0);
    }
  }
  return d;
}
`;

/**
 * Lit like a portrait on film: one hard cold key from the upper left, almost nothing on the other side, a thin icy
 * rim from behind her left shoulder and a trace of one behind the right. The rest of the frame stays dark.
 */
const LIGHT = /* glsl */ `
uniform vec3 uKeyColor;
uniform vec3 uSteel;
uniform vec3 uGun;
uniform vec3 uIce;
uniform float uPower;
const vec3 KEY = vec3(-0.7140, 0.6160, 0.3330);
const vec3 BACK = vec3(0.7700, 0.2600, -0.5830);
vec3 lit(vec3 n, vec3 v, float sky, float key, vec3 base, float gloss) {
  float nl = dot(n, KEY);
  float nv = max(dot(n, v), 0.0);
  float diffuse = pow(clamp(nl * 1.03 + 0.02, 0.0, 1.0), 1.12) * key;
  float nh = max(dot(n, normalize(KEY + v)), 0.0);
  float sheen = (0.26 * pow(nh, 9.0) + gloss * 0.85 * pow(nh, 48.0)) * key * smoothstep(0.0, 0.16, nl);
  float edge = pow(1.0 - nv, 3.4);
  float rim = edge * smoothstep(-0.05, 0.55, dot(n, BACK)) * (0.35 + 0.65 * sky);
  float hint = edge * smoothstep(0.20, 0.90, -n.x) * smoothstep(-0.2, 0.6, n.y) * sky;
  // Fill: the shadow side is dark, not empty.
  float fill = sky * sky * max(0.0150 + 0.0100 * n.y + 0.0150 * n.z + 0.008 * n.x, 0.0);
  vec3 c = base * uKeyColor * (diffuse * 1.75 + fill);
  c += uKeyColor * sheen * (0.22 + base) * 0.80;
  c += mix(uSteel, uIce, 0.42) * rim * 1.55;
  c += uSteel * hint * 0.30;
  return c * uPower;
}
`;

const HASH3 = /* glsl */ `
vec3 hash3(int i) {
  uvec3 q = uvec3(i, i + 7919, i + 104729) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = q.x ^ q.y ^ q.z;
  return vec3((uvec3(n) * uvec3(1597334673u, 3812015801u, 2798796415u)) >> 8u) / 16777216.0;
}
`;

export const BITS_VERT = /* glsl */ `
${BODY}${APART}${MORPH}${LIGHT}${HASH3}
in vec3 aCorner;
in vec3 aPos;
in vec4 aNrm;
in vec4 aData;
uniform float uSizeStep;
uniform float uOff;
uniform float uHard;
uniform float uCell;
uniform float uFall;
uniform float uDrift;
uniform float uEyes;
uniform vec3 uEyeL;
uniform vec3 uEyeR;
out vec3 vColor;
out vec2 vUv;
out float vBig;

vec3 turn(vec3 v, vec3 axis, float a) {
  return v * cos(a) + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1.0 - cos(a));
}

void main() {
  int id = gl_InstanceID;
  int kind = int(aData.y + 0.5);
  vec3 h = hash3(id);
  vec3 g = hash3(id + 500009);
  vec3 n = normalize(aNrm.xyz);
  vec3 rest = aPos;
  vec3 p = aPos + morph(id);
  float gap = aData.x * uSizeStep;
  float sky = aData.z / 255.0;
  float key = aData.w / 255.0;
  bool skin = kind == 0 || kind == 8 || kind == 1;
  // 0 for the fine grains of eyes and lips, 1 for the cubes on cheek and forehead.
  float big = kind == 0 ? smoothstep(0.0095, 0.0230, gap) : 0.0;

  // Offline: half the bits are gone. The other half keeps its place.
  float alive = step(uOff * 0.5, h.x);
  float size = gap * mix(1.06, 0.93, big);
  float tall = mix(0.42, 0.95, big);
  float hard = smoothstep(h.z * 0.55, h.z * 0.55 + 0.45, uHard);
  bool snaps = kind != 6 && kind != 5 && kind != 3 && kind != 9;

  // No two cubes sit equally deep. A few stand well clear of the skin.
  // Her neck stays inside the collar: nothing stands out of it there.
  float neck = kind == 0 ? smoothstep(0.52, 0.42, rest.z) * smoothstep(-0.52, -0.64, rest.y) : 0.0;
  p -= n * 0.035 * neck;
  if (skin || kind == 7) {
    float stand = (h.y - 0.55) * mix(0.18, 0.44, big);
    stand += big * step(0.972, g.x) * (0.45 + 0.7 * g.y);
    p += n * stand * gap * (1.0 - hard) * (1.0 - neck);
  }
  if (kind == 7) p -= n * 0.012;

  // Her left side opens: bits leave the skin, drift back and out, and come home again.
  float away = 0.0;
  float spin = 0.0;
  if (kind == 0) {
    float m = apart(rest) * (1.0 - uHard) * (1.0 - 0.7 * uOff);
    if (g.z < m * 0.92) {
      float beat = 0.5 - 0.5 * cos(6.28318 * (g.x + uDrift * (0.6 + 0.8 * g.y)));
      float reach = 0.018 + m * (0.055 + 0.42 * pow(g.y, 3.5));
      away = beat;
      p += normalize(n * 0.75 + vec3(0.80, 0.10 + 0.55 * (h.y - 0.3), -0.35)) * reach * beat;
      p.y += 0.018 * sin(6.28318 * (h.x + uDrift * 1.3)) * beat;
      spin = beat * (g.x - 0.5) * 3.6;
      // Near the ear the grains are fine. In the air they would be dust, so they grow into bits on the way out.
      size = mix(size, max(size, 0.0125 + 0.012 * h.y), beat) * (1.0 - 0.40 * beat * g.y);
    }
  }

  // Shoulders and collar come apart into falling columns.
  float fall = 0.0;
  float drop = 0.0;
  if (kind == 6 || kind == 5) {
    vec2 line = letGo(rest, kind == 5);
    fall = smoothstep(line.x + 0.02, line.x - 0.05, rest.y + (h.z - 0.5) * 0.05);
    drop = fract(h.y + uFall * (0.5 + 0.9 * line.y));
    if (kind == 6) {
      vec2 middle = (floor(rest.xz / 0.052) + 0.5) * 0.052;
      p.xz = mix(p.xz, middle, fall);
      p += n * (0.010 + 0.030 * h.y) * (1.0 - fall);
      size = mix(size, 0.0205, fall * 0.85);
    } else {
      size *= mix(0.90, 0.74, fall);
      p += n * 0.030 * fall;
    }
    float run = 0.24 + 0.66 * line.y;
    p.y -= fall * drop * run;
    size *= mix(1.0, 1.0 - 0.62 * drop, fall);
    tall = mix(kind == 5 ? 0.30 : 0.7, 1.0, fall);
    alive *= step(fall * (0.12 + 0.34 * line.y), h.x);
    // Under the collar there is nothing to see: the shirt begins where the collar ends.
    if (kind == 6 && length(rest.xz + vec2(0.0, 0.10)) < 0.52) alive *= step(rest.y, -1.13 - 0.10 * g.x);
    // Columns thin out to nothing before the picture ends.
    size *= 1.0 - smoothstep(uFloor + 0.35 - 0.35 * (uFloor + 1.87), uFloor + 0.02, p.y) * (0.75 + 0.25 * h.x);
    // Her left shoulder gives bits to the air as well.
    float m = kind == 6 ? smoothstep(0.34, 0.95, rest.x) * (1.0 - fall) : 0.0;
    if (g.z < m * 0.62) {
      float beat = 0.5 - 0.5 * cos(6.28318 * (g.x + uDrift * (0.5 + 0.7 * g.y)));
      away = beat;
      p += normalize(n + vec3(0.45, 0.55, -0.15)) * (0.02 + 0.34 * pow(g.y, 3.0)) * beat;
      spin = beat * (g.x - 0.5) * 3.0;
    }
  }

  // Alert: every bit snaps to one grid. Never finer than a few screen pixels: a finer grid would beat against the
  // pixels and draw waves on her skin. Coarse grains take several cells and stay coarse.
  float hold = 1.0;
  if (snaps) {
    float cell = max(kind == 0 || kind == 7 ? 0.0115 : 0.0070, uCell * (kind == 0 || kind == 7 ? 1.0 : 0.5));
    cell *= max(1.0, floor(gap / cell + 0.75));
    if (kind == 2) p += n * max(0.018, uCell * 1.15) * hard;
    // Large blocks of the scalp would stand out through her hair.
    if (kind == 7) p -= n * cell * 0.9 * hard;
    // On a small picture the cells are wider than the line between her lips: there the lips stay fine, or she shows teeth.
    hold = kind == 1 ? 1.0 - smoothstep(0.009, 0.014, cell) : 1.0;
    p = mix(p, (floor(p / cell) + 0.5) * cell, hard * hold);
    // The large blocks around them stand up to one block proud of the skin, so the fine lips come forward as far.
    p.z += uCell * 0.75 * hard * (1.0 - hold);
    size = mix(size, cell * 0.95, hard * hold * step(float(kind), 2.5));
    tall = mix(tall, 0.95, hard);
  }

  vec3 b = normalize(vec3(0.0, 1.0, 0.0) - n * n.y + vec3(0.0, 0.0, 1e-4));
  vec3 t = cross(b, n);
  // Brows and lashes are strands. Their roots show as bits only when everything turns to blocks.
  if (kind == 2) size *= hard;
  if (kind == 9 || (kind == 4 && uShape[4] < 0.03)) size = 0.0;
  if (kind == 4) sky *= 0.3;
  if (kind == 3) { size *= 0.62; tall = 0.8; }
  bool block = (hard * hold > 0.5 && snaps) || fall > 0.12;
  if (block) { t = vec3(1.0, 0.0, 0.0); b = vec3(0.0, 1.0, 0.0); }
  vec3 w = block ? vec3(0.0, 0.0, 1.0) : n;
  if (!block) {
    // Hand-set, not printed: a small turn on the skin, a free tumble in the air.
    float a = (g.x - 0.5) * 0.20 * big;
    vec3 t2 = t * cos(a) + b * sin(a);
    b = b * cos(a) - t * sin(a);
    t = t2;
    if (spin != 0.0) {
      vec3 axis = normalize(h - 0.5 + vec3(0.01));
      t = turn(t, axis, spin); b = turn(b, axis, spin); w = turn(w, axis, spin);
    }
  }

  int plate = plateOf(rest);
  float seam = seamOf(rest);
  vec3 center = p;
  vec3 shade = n;
  vec3 q = p;
  openSkull(plate, center, shade);
  openSkull(plate, q, t); q = p;
  openSkull(plate, q, b); q = p;
  openSkull(plate, q, w);
  float headShare = kind == 5 || kind == 6 ? 0.0 : 1.0;
  vec3 c0 = center;
  pose(headShare, center, shade);
  q = c0; pose(headShare, q, t);
  q = c0; pose(headShare, q, b);
  q = c0; pose(headShare, q, w);

  vec3 v = normalize(cameraPosition - center);
  vec3 axis = aCorner.z < 0.5 ? w : (aCorner.z < 1.5 ? t : b);
  vec3 e1 = aCorner.z < 0.5 ? t : (aCorner.z < 1.5 ? b : w);
  vec3 e2 = aCorner.z < 0.5 ? b : (aCorner.z < 1.5 ? w : t);
  vec3 half3 = vec3(1.0, 1.0, tall) * size * 0.5;
  float ha = aCorner.z < 0.5 ? half3.z : (aCorner.z < 1.5 ? half3.x : half3.y);
  float h1 = aCorner.z < 0.5 ? half3.x : (aCorner.z < 1.5 ? half3.y : half3.z);
  float h2 = aCorner.z < 0.5 ? half3.y : (aCorner.z < 1.5 ? half3.z : half3.x);
  float side = dot(v, axis) < 0.0 ? -1.0 : 1.0;
  vec3 world = center + axis * side * ha + e1 * (aCorner.x * 2.0 - 1.0) * h1 + e2 * (aCorner.y * 2.0 - 1.0) * h2;

  vec3 base = uSteel * 0.92;
  float gloss = 0.42;
  if (kind == 1) { base = uSteel * 0.60; gloss = 0.80; }
  if (kind == 8) { base = uSteel * 0.84; gloss = 0.40; }
  if (kind == 2) { base = uGun * 0.13; gloss = 0.04; }
  if (kind == 3) { base = uGun * 0.05; gloss = 0.0; }
  if (kind == 4) { base = uSteel * 0.50; gloss = 0.3; }
  if (kind == 5) { base = mix(uGun, uSteel, 0.45) * 0.80; gloss = 1.3; }
  if (kind == 6) { base = mix(uGun, uSteel, 0.30) * 0.62; gloss = 0.7; }
  if (kind == 7) { base = uSteel * mix(0.40, 0.12, uOpen); gloss = 0.10; }
  // No two bits are the same metal, and no two cubes face quite the same way: that is what makes them glint.
  base *= skin ? mix(0.93, 0.78, big) + mix(0.12, 0.36, big) * h.z : 0.80 + 0.40 * h.z;
  vec3 face = normalize(axis * side);
  float tilt = skin ? mix(0.08, 0.28, big) : kind == 5 ? 0.05 : 0.22;
  vec3 ns = normalize(mix(face, shade, mix(mix(0.80, 0.50, big), mix(0.40, 0.72, hard), max(hard, away))) + (h - 0.5) * tilt * (1.0 - 0.75 * hard));
  // In the air a bit is out of the shadow of her head and catches the key.
  key = mix(key, 1.0, max(kind == 6 ? 0.45 : kind == 5 ? 0.62 : 0.03, away * 0.60));
  sky = max(sky, max(kind == 6 ? 0.7 : kind == 5 ? 0.6 : 0.0, away));
  vec3 color = lit(ns, v, sky, key, base, gloss);
  // A small hard speculum on some of the cubes.
  float spark = pow(max(dot(ns, normalize(KEY + v)), 0.0), 120.0) * key * step(0.45, g.y);
  color += uKeyColor * spark * (0.25 + 0.95 * max(big, away));
  // Eye light on the lids and the bridge of the nose.
  float near = min(distance(p, uEyeL), distance(p, uEyeR));
  color += uIce * base * uEyes * 0.045 * smoothstep(0.30, 0.13, near) * (0.3 + 0.7 * max(n.z, 0.0));
  // The cut runs along the hairline. Bits beside it carry the light from inside.
  color += uIce * uOpen * smoothstep(0.034, 0.004, seam) * step(0.0, p.y - 0.2) * step(0.35, h.y) * 1.5;
  // Columns lose their light on the way down.
  color *= 1.0 - fall * 0.62 * drop;
  if (kind == 6 || kind == 5) color = mix(color, uGun * 0.012, smoothstep(uFloor + 0.50 - 0.50 * (uFloor + 1.87), uFloor + 0.03, p.y));

  float grey = dot(color, vec3(0.30, 0.55, 0.15));
  color = mix(color, grey * vec3(0.52, 0.58, 0.63), uOff);
  vColor = color;
  vUv = aCorner.z < 0.5 && !block ? aCorner.xy : vec2(aCorner.x, aCorner.y);
  vBig = max(big, max(fall, away));
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  if (alive < 0.5 || size < 1e-5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const BITS_FRAG = /* glsl */ `
precision highp float;
in vec3 vColor;
in vec2 vUv;
in float vBig;
out vec4 outColor;
void main() {
  // The bevel of each bit shows only when the bit is big enough on screen to have one.
  vec2 w = fwidth(vUv);
  float room = 1.0 - smoothstep(0.12, 0.40, max(w.x, w.y));
  vec2 e = min(vUv, 1.0 - vUv);
  float bevel = smoothstep(0.0, 0.15, min(e.x, e.y));
  // The two edges toward the key are bright, the other two fall into the joint.
  float lip = 1.0 - smoothstep(0.02, 0.20, min(vUv.x, 1.0 - vUv.y));
  float shape = mix(0.50 + 0.52 * bevel, 1.12, lip * vBig * 0.9);
  outColor = vec4(vColor * mix(1.0, shape, room), 1.0);
}
`;

export const SOLID_VERT = /* glsl */ `
${BODY}${APART}${MORPH}${LIGHT}
in vec3 position;
in vec4 aNrm;
in vec4 aLight;
uniform vec3 uEyeL;
uniform vec3 uEyeR;
uniform float uOff;
uniform float uHard;
out vec3 vRest;
out vec3 vColor;
flat out int vPlate;
out float vJoin;
flat out float vCollar;
void main() {
  float collar = step(0.5, aLight.w);
  float coarse = aLight.z * (1.0 - collar);
  vec3 p = position + morph(gl_VertexID);
  vec3 n = normalize(aNrm.xyz);
  float near = min(distance(p, uEyeL), distance(p, uEyeR));
  // Under the cubes the solid lies deep and dark: it is the joint between them. Under fine grains it is almost skin.
  p -= n * mix(mix(0.0035, 0.0080, smoothstep(0.17, 0.32, near)), 0.0170, coarse);
  int plate = plateOf(position);
  openSkull(plate, p, n);
  pose(1.0 - collar, p, n);
  vec3 v = normalize(cameraPosition - p);
  vec3 color = lit(n, v, max(aLight.x, collar * 0.6), max(aLight.y, collar * 0.62), uSteel * 0.92, 0.1);
  color *= mix(mix(0.78, mix(0.17, 0.60, uHard), coarse), 0.30, collar);
  if (collar < 0.5) color = mix(color, uGun * 0.006, smoothstep(-0.95, -1.12, position.y));
  vColor = mix(color, vec3(dot(color, vec3(0.33))) * 0.4, uOff);
  vRest = position;
  vPlate = plate;
  vJoin = float(plate);
  vCollar = collar;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const SOLID_FRAG = /* glsl */ `
precision highp float;
precision highp int;
${APART}
uniform float uOpen;
uniform float uOff;
uniform float uHard;
uniform vec3 uIce;
uniform vec3 uGun;
in vec3 vRest;
in vec3 vColor;
flat in int vPlate;
in float vJoin;
flat in float vCollar;
out vec4 outColor;
void main() {
  // Shoulders and collar: the solid ends column by column, where its bits begin to fall.
  if (vCollar < 0.5 && vRest.y < uFloor + 0.37 - 0.35 * (uFloor + 1.87)) discard;
  if (vRest.y < -0.90 && (vCollar > 0.5 || vRest.y < -1.02) && vRest.y < letGo(vRest, vCollar > 0.5).x) discard;
  // Her left side: the solid is missing in blocks, more of them toward the edge.
  if (vCollar < 0.5) {
    float m = apart(vRest) * (1.0 - uHard) * (1.0 - 0.7 * uOff);
    vec3 block = floor(vRest / 0.036);
    if (m > 0.02 && hash1(block.xy + block.z * 17.0) < m * 1.1 - 0.12) discard;
  }
  // A triangle that joins two plates would be stretched across the gap.
  if (uOpen > 0.004 && abs(vJoin - float(vPlate)) > 0.001) discard;
  vec3 c = vColor;
  if (!gl_FrontFacing) {
    // Inside of the skull: dark metal that catches the light of the orbiting bits.
    float d = distance(vRest, vec3(0.0, 0.72, 0.05));
    c = uGun * 0.018 + uIce * uOpen * 0.10 * smoothstep(1.0, 0.45, d) * smoothstep(0.2, 0.7, vRest.y);
  }
  outColor = vec4(c, 1.0);
}
`;

/** Brows and lashes: single tapered strands. Each one hangs on the bit at its root and moves with it. */
export const FIBRE_VERT = /* glsl */ `
${BODY}${MORPH}${LIGHT}
in vec3 aRoot;
in vec4 aGrowth;
in vec4 aStrand;
in float aBit;
uniform float uPixel;
uniform float uOff;
uniform float uHard;
uniform float uClosed;
out vec3 vColor;
out float vAlpha;
void main() {
  // aStrand: side, place along the strand, random, 0 brow / 0.5 upper lash / 1 lower lash
  vec4 aGrow = aGrowth * 0.25;
  float t = aStrand.y;
  bool brow = aStrand.w < 0.25;
  vec3 p = aRoot + morph(int(aBit + 0.5));
  vec3 grow = aGrow.xyz;
  // A lash turns down with the lid that carries it.
  if (aStrand.w > 0.25 && aStrand.w < 0.75) grow = mix(grow, vec3(grow.x * 0.9, -0.035, max(grow.z, 0.02)), clamp(uClosed, 0.0, 1.0));
  vec3 bend = brow ? vec3(0.0, -0.10, -0.12) : vec3(0.0, aStrand.w < 0.75 ? 0.30 : -0.10, -0.05);
  vec3 way = normalize(grow + bend * aGrow.w * 2.0 * t);
  p += grow * t + bend * aGrow.w * t * t;
  pose(1.0, p, way);
  vec3 v = normalize(cameraPosition - p);
  vec3 side = normalize(cross(way, v));
  float width = (brow ? 0.0050 : 0.0046) * (1.0 - 0.80 * t) * (0.75 + 0.5 * aStrand.z);
  float pixel = uPixel * distance(cameraPosition, p);
  float real = max(width, pixel);
  vAlpha = clamp(width / real, 0.0, 1.0) * (1.0 - smoothstep(0.80, 1.0, t)) * (brow ? 0.55 + 0.45 * smoothstep(0.0, 0.15, t) : 1.0);
  if (aStrand.w > 0.75) vAlpha *= 0.55;
  p += side * (aStrand.x * 2.0 - 1.0) * real * 0.5;
  float along = dot(way, normalize(KEY + v));
  vec3 c = uGun * (brow ? 0.055 + 0.060 * aStrand.z : 0.012) + uSteel * pow(max(1.0 - along * along, 0.0), 40.0) * (brow ? 0.050 : 0.010);
  vColor = mix(c, vec3(dot(c, vec3(0.33))), uOff) * uPower;
  if (brow) vAlpha *= 1.0 - smoothstep(0.3, 0.7, uHard);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const FIBRE_FRAG = /* glsl */ `
precision highp float;
in vec3 vColor;
in float vAlpha;
out vec4 outColor;
void main() {
  if (vAlpha < 0.02) discard;
  outColor = vec4(vColor, vAlpha);
}
`;

export const HAIR_VERT = /* glsl */ `
${BODY}${LIGHT}
in vec3 position;
in vec4 aTangent;
in vec4 aPack;
uniform vec2 uSwing;
uniform float uPixel;
uniform float uPulse;
uniform float uFlow;
uniform float uOff;
out vec3 vColor;
out float vEdge;
out float vJoin;
out float vAlpha;
flat out int vPlate;
void main() {
  // aPack: side, place along the strand, random, depth in the hair
  vec4 aStrand = vec4(aPack.x * 2.0 - 1.0, aPack.yzw);
  float aKind = floor(aTangent.w * 127.0 + 0.5);
  float t = aStrand.y;
  float root = t;
  vec3 p = position;
  vec3 d = normalize(aTangent.xyz);
  int plate = aKind > 1.5 ? 0 : (aKind > 0.5 ? 3 : plateOf(p));
  openSkull(plate, p, d);
  float head = aKind > 1.5 ? smoothstep(1.15, 0.30, t) : 1.0;
  // The loose strand hangs: the root turns with the head, the tip follows late and swings past.
  if (aKind > 1.5) p += vec3(uSwing.x, 0.0, uSwing.y) * t * t * (0.85 + 0.3 * aStrand.z);
  pose(head, p, d);
  vec3 v = normalize(cameraPosition - p);
  vec3 side = normalize(cross(d, v));
  float width = (aKind > 1.5 ? 0.0062 : 0.0058) * (0.75 + 0.5 * aStrand.z);
  width *= aKind > 1.5 ? (smoothstep(1.02, 0.55, t) * 0.85 + 0.15) * smoothstep(-0.02, 0.14, t) : 0.35 + 0.65 * smoothstep(0.0, 0.14, t);
  float pixel = uPixel * distance(cameraPosition, p) * 1.15;
  float real = max(width, pixel);
  float thin = clamp(width / real, 0.0, 1.0);
  p += side * aStrand.x * real * 0.5;

  // Light on fibres: two bands across the hair, one bright and one tinted and shifted to the root.
  vec3 h = normalize(KEY + v);
  float th = dot(d, h);
  float shift = (aStrand.z - 0.5) * 0.16;
  float s1 = pow(max(1.0 - (th + 0.05 + shift) * (th + 0.05 + shift), 0.0), 60.0);
  float s2 = pow(max(1.0 - (th - 0.14 + shift) * (th - 0.14 + shift), 0.0), 16.0);
  vec3 out3 = normalize(position - vec3(0.0, 0.42, -0.12));
  if (aKind > 0.5) out3 = normalize(position - (aKind > 1.5 ? vec3(0.2, position.y, 0.1) : vec3(0.0, 1.50, -0.62)));
  out3 = normalize(mix(out3, uHead * out3, 1.0));
  float face = smoothstep(-0.45, 0.85, dot(out3, KEY));
  float kd = sqrt(max(1.0 - dot(d, KEY) * dot(d, KEY), 0.0)) * face;
  float deep = mix(0.12, 1.0, aStrand.w * aStrand.w) * (0.70 + 0.55 * fract(aStrand.z * 31.7));
  float edge = pow(1.0 - abs(dot(out3, v)), 3.0) * (0.35 + 0.65 * smoothstep(-0.2, 0.8, out3.x));
  vec3 base = mix(uGun, uSteel, 0.62 + 0.45 * aStrand.z);
  vec3 c = base * uKeyColor * (kd * 0.62 + 0.022) * deep;
  c += uKeyColor * (s1 * 1.15 + s2 * 0.34) * face * deep;
  // Hair drawn tight over a skull shines in one soft band across all strands.
  if (aKind < 0.5) c += uKeyColor * exp(-pow((t - 0.40 - 0.10 * (aStrand.z - 0.5)) / 0.13, 2.0)) * face * face * deep * 0.62;
  c += uSteel * edge * 0.34 * deep;
  // The loose strand stands clear of her, so the back light finds every filament of it.
  if (aKind > 1.5) c += uSteel * (0.05 + 0.30 * s2 + 0.22 * smoothstep(0.55, 1.0, aStrand.z)) * deep;
  // The first part of a strand is skin colour, so the hairline fades in.
  if (aKind < 0.5) c = mix(uSteel * uKeyColor * (0.06 + 0.50 * smoothstep(-0.1, 1.05, dot(out3, KEY))), c, smoothstep(0.02, 0.16, t));
  c *= uPower * mix(0.35, 1.0, thin);
  c = mix(c, dot(c, vec3(0.33)) * vec3(0.44, 0.51, 0.57), uOff);

  // A pulse of data runs from the skin to the knot on a few strands at a time.
  float on = step(fract(aStrand.z * 57.31), 0.05 + 0.13 * uPulse) * min(uPulse * 3.0, 1.0);
  float at = fract(uFlow * 0.55 + aStrand.z * 13.7) * 1.3 - 0.1;
  float run = aKind > 1.5 ? 1.0 - t : t;
  float dash = exp(-pow((run - at) / 0.045, 2.0)) + 0.30 * smoothstep(-0.30, 0.0, run - at) * step(run, at);
  c += uIce * on * dash * 1.7 * (0.3 + 0.7 * deep);
  vColor = c;
  vEdge = aStrand.x;
  vJoin = float(plate);
  // Roots and tips fade by coverage, so neither has a cut end.
  vAlpha = aKind > 1.5 ? smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.86, t + 0.08 * aStrand.z) : (aKind > 0.5 ? 1.0 : smoothstep(0.0, 0.05 + 0.10 * aStrand.z, root));
  // A few strands of the sideburn would end in the air beside her cheek.
  if (aKind < 0.5) vAlpha *= smoothstep(0.24, 0.40, position.y + 2.0 * max(-position.z - 0.35, 0.0));
  vPlate = plate;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const HAIR_FRAG = /* glsl */ `
precision highp float;
precision highp int;
uniform float uOpen;
in vec3 vColor;
in float vEdge;
in float vJoin;
in float vAlpha;
flat in int vPlate;
out vec4 outColor;
void main() {
  // The filaments are cut clean along the seam.
  if (uOpen > 0.004 && abs(vJoin - float(vPlate)) > 0.001) discard;
  if (vAlpha < 0.02) discard;
  outColor = vec4(vColor * (1.0 - 0.45 * vEdge * vEdge), vAlpha);
}
`;

export const EYE_VERT = /* glsl */ `
${BODY}
in vec3 position;
in vec4 aEye;
out vec3 vLocal;
out vec3 vWorld;
out float vSide;
void main() {
  vLocal = position;
  vec3 p = aEye.xyz + position * aEye.w * 0.985;
  vec3 n = position;
  pose(1.0, p, n);
  vWorld = p;
  vSide = sign(aEye.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const EYE_FRAG = /* glsl */ `
precision highp float;
uniform vec3 cameraPosition;
uniform mat3 uHead;
uniform vec3 uGaze;
uniform float uAperture;
uniform float uEyes;
uniform float uLid;
uniform float uPower;
uniform vec3 uSteel;
uniform vec3 uGun;
uniform vec3 uHot;
uniform vec3 uIce;
uniform vec3 uKeyColor;
in vec3 vLocal;
in vec3 vWorld;
in float vSide;
out vec4 outColor;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 d = normalize(vLocal);
  vec3 g = normalize(uGaze + vec3(-vSide * 0.016, 0.0, 0.0));
  vec3 gx = normalize(cross(vec3(0.0, 1.0, 0.0), g));
  vec3 gy = cross(g, gx);
  vec2 q = vec2(dot(d, gx), dot(d, gy));
  float r = length(q) / 0.485;
  if (dot(d, g) < 0.0) r = 9.0;
  float px = max(fwidth(r), 1e-4);
  float a = atan(q.y, q.x);

  // The white of the eye is a ball in a socket: dark in the corners, darker under the lid, nearly gone on her far side.
  float corner = smoothstep(1.0, 0.25, abs(d.x));
  float lidShade = smoothstep(0.42, -0.16, d.y + uLid) * (0.48 + 0.52 * corner);
  vec3 n = normalize(uHead * d);
  float key = smoothstep(-0.10, 1.0, dot(n, vec3(-0.7140, 0.6160, 0.3330))) * (vSide < 0.0 ? 1.0 : 0.42);
  vec2 grain = floor(vec2(atan(d.x, d.z), asin(clamp(d.y, -1.0, 1.0))) * 46.0);
  vec3 c = uSteel * (0.050 + 1.25 * key) * lidShade * (0.90 + 0.16 * hash(grain));

  // Iris: rings of small bits around the aperture. The light sits low in it, as in a real eye lit from above.
  float ring = floor(r * 11.0);
  float cells = 34.0 + ring * 5.0;
  float cell = hash(vec2(floor((a / 6.2832 + 0.5) * cells), ring));
  float fibre = 0.45 + 0.85 * cell;
  float band = smoothstep(uAperture, uAperture + 0.10, r) * (1.0 - smoothstep(0.60, 0.95, r));
  float low = 0.55 + 0.45 * smoothstep(0.35, -0.75, q.y / 0.485);
  vec3 iris = uGun * 0.05 + mix(uIce, uHot, 0.25 + 0.4 * cell) * band * fibre * low * mix(0.07, 0.34, uEyes) * (0.35 + 0.65 * lidShade);
  float aperture = 1.0 - smoothstep(0.024, 0.024 + px * 1.3, abs(r - uAperture));
  iris += uHot * aperture * low * mix(0.06, 0.80, uEyes);
  iris *= 1.0 - (1.0 - smoothstep(uAperture - 0.05, uAperture - 0.05 + px, r)) * 0.97;
  float limbus = 1.0 - smoothstep(1.0 - max(px, 0.05), 1.0 + max(px, 0.05), r);
  c = mix(c, iris, limbus);
  c *= 1.0 - 0.60 * smoothstep(0.78, 0.98, r) * (1.0 - smoothstep(1.02, 1.20, r));

  // The key as one small point on the wet surface, high on the side it comes from.
  vec2 w = q / 0.485 - vec2(-0.34, 0.30);
  float glint = 1.0 - smoothstep(0.085, 0.085 + max(px * 1.5, 0.05), length(w * vec2(1.0, 0.85)));
  c += uKeyColor * glint * mix(0.12, vSide < 0.0 ? 1.15 : 0.60, uEyes);
  outColor = vec4(c * uPower, 1.0);
}
`;

/** The ring behind her head. Its outline is the last second and a half of `level`, newest at the bottom. */
export const RING_VERT = /* glsl */ `
precision highp float;
precision highp int;
uniform mat4 projectionMatrix;
uniform mat4 viewMatrix;
uniform vec3 uRing;
uniform float uRadius;
uniform float uTrace[64];
uniform float uListen;
uniform float uTick[7];
uniform float uOff;
in vec4 aRing;
in vec3 aPart;
out vec2 vAcross;
out float vAngle;
flat out float vKind;
flat out float vLit;
out float vLevel;
void main() {
  float a = aRing.x;
  // 0 at the bottom, 1 at the top, on both sides.
  float age = abs(atan(cos(a), -sin(a))) / 3.14159265;
  float at = age * 62.0;
  int i = int(floor(at));
  float level = mix(uTrace[i], uTrace[i + 1], fract(at)) * uListen;
  float lit = aPart.x > 0.5 && aPart.x < 1.5 ? uTick[int(aPart.y + 0.5)] : 0.0;
  float r = uRadius + aRing.y * (1.0 + (aPart.x < 0.5 ? level * 0.7 : 0.0)) + (aPart.x < 0.5 ? level * 0.085 : 0.0);
  r += aPart.x > 0.5 && aPart.x < 1.5 ? sign(aRing.y) * 0.022 * lit : 0.0;
  vec3 p = uRing + vec3(cos(a) * r, sin(a) * r, aRing.z);
  vAcross = vec2(aRing.w, aPart.z);
  vAngle = a;
  vKind = aPart.x;
  vLit = lit;
  vLevel = level;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const RING_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uGun;
uniform vec3 uSteel;
uniform vec3 uIce;
uniform vec3 uHot;
uniform vec3 uRed;
uniform float uAlert;
uniform float uOff;
uniform float uPower;
in vec2 vAcross;
in float vAngle;
in float vLevel;
flat in float vKind;
flat in float vLit;
out vec4 outColor;
void main() {
  // Brushed metal in a circle: the light runs around it.
  float sweep = 0.30 + 0.70 * pow(0.5 + 0.5 * cos(vAngle - 2.35), 3.0) + 0.38 * pow(0.5 + 0.5 * cos(vAngle - 0.15), 8.0);
  float edge = smoothstep(0.45, 1.0, abs(vAcross.x));
  vec3 c = mix(uGun, uSteel, 0.04 + 0.66 * edge) * (0.07 + (0.34 + 0.44 * edge) * sweep);
  c = mix(c, uIce * (0.34 + 0.72 * edge), clamp(vLevel * 1.7, 0.0, 0.92));
  if (vKind > 0.5) c = mix(mix(uGun, uSteel, 0.35) * (0.22 + 0.5 * sweep), uIce * 1.9, vLit);
  if (vKind > 1.5) {
    if (uAlert < 0.01) discard;
    // The red line draws itself from its middle.
    if (abs(vAcross.y) > uAlert) discard;
    c = uRed * 1.25;
  }
  c = mix(c, dot(c, vec3(0.33)) * vec3(0.49, 0.56, 0.62), uOff);
  outColor = vec4(c * mix(1.0, uPower, 0.5), 1.0);
}
`;

/** Bits that think: some circle inside the open skull, the rest stream to the module that is being read. */
export const MIND_VERT = /* glsl */ `
${BODY}
in vec3 aCorner;
uniform int uOrbit;
uniform float uTime;
uniform float uFlow;
uniform float uStream[12];
uniform vec3 uGoal[12];
uniform vec3 uRing;
uniform float uRadius;
uniform vec3 uIce;
uniform vec3 uHot;
uniform vec3 uSteel;
out vec3 vColor;
float hash(float x) { return fract(sin(x * 91.3458) * 47453.5453); }
void main() {
  float id = float(gl_InstanceID);
  vec3 p;
  float size;
  float glow;
  vec3 a = vec3(hash(id + 0.13), hash(id + 0.57), hash(id + 0.91));
  if (gl_InstanceID < uOrbit) {
    float shell = floor(a.x * 3.0);
    float r = 0.18 + 0.105 * shell + 0.022 * (a.y - 0.5);
    float speed = (shell == 1.0 ? -1.0 : 1.0) * (0.85 - 0.18 * shell);
    float th = a.y * 6.2832 * 7.0 + uTime * speed;
    float tilt = 0.30 + shell * 0.55;
    vec3 o = vec3(cos(th) * r, (a.z - 0.5) * 0.030, sin(th) * r);
    o.yz = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * o.yz;
    float roll = shell * 2.1;
    o.xz = mat2(cos(roll), sin(roll), -sin(roll), cos(roll)) * o.xz;
    float rise = smoothstep(a.z * 0.5, a.z * 0.5 + 0.5, uOpen);
    p = vec3(0.0, 0.80 + 0.14 * uOpen, 0.16) + o * rise;
    vec3 n = vec3(0.0, 0.0, 1.0);
    pose(1.0, p, n);
    size = 0.0145 * (0.6 + 0.8 * a.z) * rise;
    glow = 0.55 + 1.1 * step(0.82, a.x * 3.0 - shell);
  } else {
    float k = id - float(uOrbit);
    int s = int(floor(k / 110.0));
    float on = uStream[s];
    float t = fract((mod(k, 110.0) + 0.7 * a.x) / 110.0 + uFlow * 0.30);
    vec3 from = vec3(0.0, 0.98, 0.10);
    vec3 n = vec3(0.0, 0.0, 1.0);
    pose(1.0, from, n);
    vec3 to = uGoal[s];
    // Up and out of the skull, over the shoulder of the head, then to the tick. Never above the ring: the picture ends there.
    vec3 lift = vec3(to.x * 0.55, min(max(to.y, 0.0) * 0.35 + 1.62, uRing.y + uRadius + 0.16), 0.05);
    float u = 1.0 - t;
    p = u * u * from + 2.0 * u * t * lift + t * t * to;
    p += (a - 0.5) * 0.035 * sin(3.1416 * t);
    size = 0.0150 * (0.55 + 0.75 * a.y) * on * smoothstep(0.0, 0.10, t) * smoothstep(1.0, 0.97, t);
    glow = 0.5 + 1.5 * step(0.80, a.z);
  }
  vec3 axis = aCorner.z < 0.5 ? vec3(0.0, 0.0, 1.0) : (aCorner.z < 1.5 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0));
  vec3 e1 = axis.yzx, e2 = axis.zxy;
  float side = dot(cameraPosition - p, axis) < 0.0 ? -1.0 : 1.0;
  p += (axis * side + e1 * (aCorner.x * 2.0 - 1.0) + e2 * (aCorner.y * 2.0 - 1.0)) * size * 0.5;
  vColor = mix(uIce, uHot, step(1.2, glow)) * glow * (aCorner.z < 0.5 ? 1.0 : 0.55);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  if (size < 1e-5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const MIND_FRAG = /* glsl */ `
precision highp float;
in vec3 vColor;
out vec4 outColor;
void main() { outColor = vec4(vColor, 1.0); }
`;

export const SCREEN_VERT = /* glsl */ `
precision highp float;
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Bloom, down: 13 taps, so that single bright bits do not flicker. The first pass keeps only what is brighter than paper. */
export const DOWN_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uCut;
in vec2 vUv;
out vec4 outColor;
vec3 take(vec2 o) {
  vec3 c = min(texture(uSource, vUv + o * uTexel).rgb, vec3(6.0));
  if (uCut <= 0.0) return c;
  float m = max(c.r, max(c.g, c.b));
  return c * smoothstep(uCut, uCut + 0.55, m) / (1.0 + 0.25 * m);
}
void main() {
  vec3 c = take(vec2(0.0)) * 0.125;
  c += (take(vec2(-1.0, -1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0)) + take(vec2(1.0, 1.0))) * 0.125;
  c += (take(vec2(-2.0, 0.0)) + take(vec2(2.0, 0.0)) + take(vec2(0.0, -2.0)) + take(vec2(0.0, 2.0))) * 0.0625;
  c += (take(vec2(-2.0, -2.0)) + take(vec2(2.0, -2.0)) + take(vec2(-2.0, 2.0)) + take(vec2(2.0, 2.0))) * 0.03125;
  outColor = vec4(c, 1.0);
}
`;

/** Bloom, up: a 9-tap tent added onto the next larger level. */
export const UP_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uGain;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    float w = float((2 - abs(x)) * (2 - abs(y))) / 16.0;
    c += texture(uSource, vUv + vec2(x, y) * uTexel).rgb * w;
  }
  outColor = vec4(c * uGain, 1.0);
}
`;

/** Air behind her: a soft pool of cold light on her dark side, so that her outline is never lost in the ground. */
export const BACK_FRAG = /* glsl */ `
precision highp float;
uniform vec3 uGround;
uniform vec3 uHaze;
uniform vec2 uCentre;
uniform float uAspect;
uniform float uBreadth;
in vec2 vUv;
out vec4 outColor;
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0) / uBreadth;
  float pool = exp(-dot(d, d) * 8.0);
  // The frame of the picture is never seen: at every edge the air is as dark as the page around it.
  vec2 rim = smoothstep(vec2(0.0), vec2(0.42), min(vUv, 1.0 - vUv));
  pool *= rim.x * rim.y * 1.15;
  vec3 c = uGround + uHaze * pool;
  // The picture has few steps in the dark: the noise is as wide as one of them.
  outColor = vec4(c * (1.0 + (noise(gl_FragCoord.xy) - 0.5) * 0.045), 1.0);
}
`;

export const FINAL_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uSource;
uniform sampler2D uBloom;
uniform float uGlow;
in vec2 vUv;
out vec4 outColor;
vec3 toScreen(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec3 c = texture(uSource, vUv).rgb + texture(uBloom, vUv).rgb * uGlow;
  // Soft shoulder: paper white stays, only light sources bend.
  vec3 over = max(c - 0.72, 0.0);
  c = min(c, 0.72) + 0.28 * (1.0 - exp(-over / 0.42));
  c = toScreen(c);
  // Two fixed noise fields shifted by half a step: no banding, nothing moves.
  float n = noise(gl_FragCoord.xy) - 0.5 + noise(gl_FragCoord.yx + 37.0) - 0.5;
  outColor = vec4(c + n / 255.0, 1.0);
}
`;
