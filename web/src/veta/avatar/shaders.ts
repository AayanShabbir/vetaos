/* GLSL for the avatar. All colours arrive as uniforms read from the design tokens, in linear light. */

/** Shared by every part that moves with her: blend shapes, the opening skull, the turn of the head. */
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
  float chest = smoothstep(-0.7, -1.5, p.y);
  p += vec3(0.0, 0.006 + 0.010 * chest, 0.010 * chest) * uBreath;
  p += uShift * (0.45 + 0.55 * w);
}
`;

const MORPH = /* glsl */ `
uniform highp sampler2D uMorph;
uniform int uRows;
uniform float uShape[8];
vec3 morph(int id) {
  vec3 d = vec3(0.0);
  for (int k = 0; k < 8; k++) {
    if (abs(uShape[k]) > 0.001) d += uShape[k] * texelFetch(uMorph, ivec2(id & 2047, (id >> 11) + k * uRows), 0).xyz;
  }
  return d;
}
`;

/** One cold key from her right, a soft sky, two thin rims from behind. Metal, not skin: tight falloff, broad cool sheen. */
const LIGHT = /* glsl */ `
uniform vec3 uKeyColor;
uniform vec3 uSteel;
uniform vec3 uGun;
uniform vec3 uIce;
uniform float uPower;
const vec3 KEY = vec3(-0.7947, 0.4768, 0.3757);
vec3 lit(vec3 n, vec3 v, float sky, float key, vec3 base, float gloss) {
  float nl = dot(n, KEY);
  float nv = max(dot(n, v), 0.0);
  float diffuse = smoothstep(-0.10, 1.05, nl);
  diffuse *= mix(diffuse, 1.0, 0.45) * key;
  vec3 h = normalize(KEY + v);
  float nh = max(dot(n, h), 0.0);
  float sheen = (0.34 * pow(nh, 10.0) + gloss * 0.90 * pow(nh, 52.0)) * key * smoothstep(-0.02, 0.18, nl);
  // A long softbox high in front: the band that makes metal look like metal.
  vec3 r = reflect(-v, n);
  float box = smoothstep(0.30, 0.78, r.y) * smoothstep(-0.65, 0.35, r.z) * (1.0 - smoothstep(0.35, 0.95, abs(r.x + 0.1)));
  float edge = pow(1.0 - nv, 2.4);
  float back = edge * (1.25 * smoothstep(0.10, 0.85, n.x) + 0.35 * smoothstep(0.15, 0.95, -n.x)) * (0.25 + 0.75 * sky);
  // Fill: just enough to keep the shadow side readable.
  float ambient = sky * sky * max(0.052 + 0.040 * n.y + 0.030 * n.z + 0.018 * n.x, 0.0);
  vec3 c = base * uKeyColor * (diffuse * 1.30 + ambient * 0.85);
  c += uKeyColor * sheen * (0.25 + base) * 0.66;
  c += uSteel * box * sky * (0.012 + gloss * 0.075);
  c += uSteel * back * 0.85;
  return c * uPower;
}
`;

export const BITS_VERT = /* glsl */ `
${BODY}${MORPH}${LIGHT}
in vec3 aCorner;
in vec3 aPos;
in vec4 aNrm;
in vec4 aData;
uniform float uSizeStep;
uniform float uSpread;
uniform float uOff;
uniform float uHard;
uniform float uCell;
uniform float uFlow;
uniform float uEyes;
uniform vec3 uEyeL;
uniform vec3 uEyeR;
out vec3 vColor;
out vec2 vUv;

vec3 hash3(int i) {
  uvec3 q = uvec3(i, i + 7919, i + 104729) * uvec3(1597334673u, 3812015801u, 2798796415u);
  uint n = q.x ^ q.y ^ q.z;
  return vec3((uvec3(n) * uvec3(1597334673u, 3812015801u, 2798796415u)) >> 8u) / 16777216.0;
}

void main() {
  int id = gl_InstanceID;
  int kind = int(aData.y + 0.5);
  vec3 h = hash3(id);
  vec3 n = normalize(aNrm.xyz);
  vec3 rest = aPos;
  vec3 p = aPos + morph(id);
  float gap = aData.x * uSizeStep * uSpread;
  float sky = aData.z / 255.0;
  float key = aData.w / 255.0;
  bool skin = kind == 0 || kind == 8 || kind == 1;

  // Offline: half the bits are gone. The other half keeps its place.
  float alive = step(uOff * 0.5, h.x);
  float size = gap * 1.06;
  float tall = 0.42;
  float wide = 1.0;
  vec3 up = vec3(0.0, 1.0, 0.0);
  float hard = smoothstep(h.z * 0.55, h.z * 0.55 + 0.45, uHard);

  // Away from the face the bits sit looser.
  float loose = smoothstep(0.20, -0.45, p.z);
  if (kind == 0) p += n * (h.y - 0.45) * gap * (0.30 + 1.6 * loose) * (1.0 - hard);
  if (kind == 7) { p += n * (h.y - 0.7) * 0.02; size *= 1.05; }

  // Shoulders come apart into falling columns.
  float fall = 0.0;
  if (kind == 6) {
    fall = smoothstep(-1.16, -1.78, p.y + (h.z - 0.5) * 0.24);
    float lattice = 0.058;
    vec2 cell = (floor(p.xz / lattice) + 0.5) * lattice;
    float lane = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
    p.xz = mix(p.xz, cell, smoothstep(0.0, 0.45, fall));
    float drop = fract(h.y + uFlow * (0.35 + 0.65 * lane));
    p.y -= fall * drop * (0.35 + 0.75 * lane);
    p += n * (0.018 + 0.030 * h.y) * (1.0 - fall);
    size *= mix(1.0, 0.72 - 0.34 * drop, fall);
    tall = mix(0.5, 1.0, fall);
    alive *= step(fall * (0.10 + 0.55 * lane), h.x + 0.12);
  }

  // Alert: every bit snaps to one grid.
  if (kind != 6 && kind != 5 && kind != 3) {
    // Never finer than a few screen pixels: a finer grid would beat against the pixels and draw waves on her skin.
    float cell = max(kind == 0 || kind == 7 ? 0.0115 : 0.0070, uCell * (kind == 0 || kind == 7 ? 1.0 : 0.5));
    if (kind == 2) p += n * max(0.018, uCell * 1.15) * hard;
    p = mix(p, (floor(p / cell) + 0.5) * cell, hard);
    size = mix(size, cell * 0.93, hard * step(float(kind), 2.5));
    tall = mix(tall, 0.93, hard);
  }

  vec3 b = normalize(up - n * dot(up, n) + vec3(0.0, 0.0, 1e-4));
  vec3 t = cross(b, n);
  if (kind == 2) {
    // Brow bits are short strokes that lean outward, steeper near the nose.
    float s = p.x < 0.0 ? -1.0 : 1.0;
    float a = s * mix(1.15, 0.10, smoothstep(0.10, 0.40, abs(p.x)));
    vec3 t2 = t * cos(a) + b * sin(a);
    b = b * cos(a) - t * sin(a);
    t = t2;
    wide = mix(2.5, 1.0, hard);
    size *= mix(0.86, 1.0, hard);
    p += n * (0.004 + 0.007 * h.y);
  }
  if (kind == 5) { size = gap * 0.90; tall = 0.30; }
  if (kind == 3) { size *= 0.80; tall = 0.9; }
  if ((hard > 0.5 && kind != 6 && kind != 5) || fall > 0.12) { t = vec3(1.0, 0.0, 0.0); b = vec3(0.0, 1.0, 0.0); }
  vec3 up3 = (hard > 0.5 && kind != 6 && kind != 5) || fall > 0.12 ? vec3(0.0, 0.0, 1.0) : n;

  int plate = plateOf(rest);
  float seam = seamOf(rest);
  vec3 center = p;
  vec3 shade = n;
  openSkull(plate, center, shade);
  vec3 dummy = p + t;
  vec3 tt = t, bb = b, uu = up3;
  vec3 q = p;
  openSkull(plate, q, tt); q = p;
  openSkull(plate, q, bb); q = p;
  openSkull(plate, q, uu);
  float headShare = kind == 5 || kind == 6 ? 0.0 : 1.0;
  vec3 c0 = center;
  pose(headShare, center, shade);
  vec3 c1 = c0; pose(headShare, c1, tt);
  c1 = c0; pose(headShare, c1, bb);
  c1 = c0; pose(headShare, c1, uu);

  vec3 v = normalize(cameraPosition - center);
  vec3 axis = aCorner.z < 0.5 ? uu : (aCorner.z < 1.5 ? tt : bb);
  vec3 e1 = aCorner.z < 0.5 ? tt : (aCorner.z < 1.5 ? bb : uu);
  vec3 e2 = aCorner.z < 0.5 ? bb : (aCorner.z < 1.5 ? uu : tt);
  vec3 half3 = vec3(wide, wide > 1.0 ? 0.62 : 1.0, tall) * size * 0.5;
  float ha = aCorner.z < 0.5 ? half3.z : (aCorner.z < 1.5 ? half3.x : half3.y);
  float h1 = aCorner.z < 0.5 ? half3.x : (aCorner.z < 1.5 ? half3.y : half3.z);
  float h2 = aCorner.z < 0.5 ? half3.y : (aCorner.z < 1.5 ? half3.z : half3.x);
  float side = dot(v, axis) < 0.0 ? -1.0 : 1.0;
  vec3 world = center + axis * side * ha + e1 * (aCorner.x * 2.0 - 1.0) * h1 + e2 * (aCorner.y * 2.0 - 1.0) * h2;

  // The cut runs along the hairline. Bits beside it carry the light from inside.
  float glow = uOpen * smoothstep(0.034, 0.004, seam) * step(0.0, p.y - 0.2) * step(0.35, h.y);

  vec3 base = uSteel * 0.92;
  float gloss = 0.36;
  if (kind == 1) { base = uSteel * 0.50; gloss = 0.95; }
  if (kind == 8) { base = uSteel * 0.80; gloss = 0.42; }
  if (kind == 2) { base = uGun * 0.13; gloss = 0.04; }
  if (kind == 3) { base = uGun * 0.05; gloss = 0.0; if (p.y < uEyeL.y - 0.015) size *= step(0.80, h.x) * 0.7; }
  if (kind == 4) { base = uSteel * 0.55; gloss = 0.3; }
  if (kind == 5) { base = mix(uGun, uSteel, 0.30) * 0.34; gloss = 1.6; }
  if (kind == 6) { base = mix(uGun, uSteel, 0.10) * mix(0.80, 1.1, fall); gloss = 0.5; }
  if (kind == 7) { base = uSteel * mix(0.46, 0.15, uOpen); gloss = 0.10; }
  // No two bits are the same metal.
  base *= skin ? 0.86 + 0.24 * h.z : 0.86 + 0.28 * h.z;
  vec3 face = normalize(axis * side);
  vec3 ns = normalize(mix(face, shade, mix(0.74, 0.40, hard)) + (h - 0.5) * (skin ? 0.13 : kind == 5 ? 0.035 : 0.14) * (1.0 - 0.8 * hard));
  vec3 color = lit(ns, v, kind == 6 ? max(sky, 0.75) : sky, mix(key, 1.0, kind == 6 ? 0.30 : 0.04), base, gloss);
  // Eye light on the lids and the bridge of the nose.
  float near = min(distance(p, uEyeL), distance(p, uEyeR));
  color += uIce * base * uEyes * 0.06 * smoothstep(0.30, 0.13, near) * (0.3 + 0.7 * max(n.z, 0.0));
  color += uIce * glow * 1.5;
  if (kind == 6) color *= 1.0 - 0.80 * smoothstep(-1.40, -2.02, p.y);

  float grey = dot(color, vec3(0.30, 0.55, 0.15));
  color = mix(color, grey * vec3(0.52, 0.58, 0.63), uOff);
  vColor = color;
  vUv = aCorner.xy;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  if (alive < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const BITS_FRAG = /* glsl */ `
precision highp float;
in vec3 vColor;
in vec2 vUv;
out vec4 outColor;
void main() {
  // The bevel of each bit shows only when the bit is big enough on screen to have one.
  vec2 w = fwidth(vUv);
  float room = 1.0 - smoothstep(0.10, 0.34, max(w.x, w.y));
  vec2 e = min(vUv, 1.0 - vUv);
  float bevel = smoothstep(0.0, 0.16, min(e.x, e.y));
  outColor = vec4(vColor * mix(1.0, 0.62 + 0.42 * bevel, room), 1.0);
}
`;

export const SOLID_VERT = /* glsl */ `
${BODY}${MORPH}${LIGHT}
in vec3 position;
in vec3 normal;
in vec2 aLight;
uniform vec3 uEyeL;
uniform vec3 uEyeR;
uniform float uOff;
out vec3 vRest;
out vec3 vColor;
flat out int vPlate;
out float vJoin;
flat out float vShell;
void main() {
  vec3 p = position + morph(gl_VertexID);
  vec3 n = normal;
  float near = min(distance(p, uEyeL), distance(p, uEyeR));
  p -= n * mix(0.0035, 0.0100, smoothstep(0.17, 0.32, near));
  int plate = plateOf(position);
  openSkull(plate, p, n);
  // The collar is the last part of the mesh; it does not turn with the head.
  pose(aLight.y > 1.5 ? 0.0 : 1.0, p, n);
  vec3 v = normalize(cameraPosition - p);
  float key = aLight.y > 1.5 ? aLight.y - 2.0 : aLight.y;
  vec3 color = lit(n, v, aLight.x, key, uSteel * 0.92, 0.1) * mix(0.72, 0.30, step(1.5, aLight.y));
  if (aLight.y < 1.5) color *= mix(1.0, 0.07, smoothstep(-1.10, -1.18, position.y));
  vColor = mix(color, vec3(dot(color, vec3(0.33))) * 0.4, uOff);
  vRest = position;
  vPlate = plate;
  vJoin = float(plate);
  vShell = step(1.5, aLight.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const SOLID_FRAG = /* glsl */ `
precision highp float;
precision highp int;
uniform float uOpen;
uniform vec3 uIce;
uniform vec3 uGun;
in vec3 vRest;
in vec3 vColor;
flat in int vPlate;
in float vJoin;
flat in float vShell;
out vec4 outColor;
void main() {
  // Shoulders: the solid ends column by column, on the same lattice as the falling bits.
  if (vShell < 0.5 && vRest.y < -1.2) {
    vec2 cell = (floor(vRest.xz / 0.058) + 0.5) * 0.058;
    float lane = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
    if (vRest.y < -1.27 - 0.42 * lane * lane - 0.10 * abs(vRest.x)) discard;
  }
  // A triangle that joins two plates would be stretched across the gap.
  if (uOpen > 0.004 && abs(vJoin - float(vPlate)) > 0.001) discard;
  vec3 c = vColor;
  if (!gl_FrontFacing) {
    // Inside of the skull: dark metal that catches the light of the orbiting bits.
    float d = distance(vRest, vec3(0.0, 0.72, 0.05));
    c = uGun * 0.05 + uIce * uOpen * 0.10 * smoothstep(1.0, 0.45, d) * smoothstep(0.2, 0.7, vRest.y);
  }
  outColor = vec4(c, 1.0);
}
`;

export const HAIR_VERT = /* glsl */ `
${BODY}${LIGHT}
in vec3 position;
in vec3 aTangent;
in vec4 aStrand;
in float aKind;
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
  float t = aStrand.y;
  float root = t;
  vec3 p = position;
  vec3 d = aTangent;
  int plate = aKind > 1.5 ? 0 : (aKind > 0.5 ? 3 : plateOf(p));
  openSkull(plate, p, d);
  float head = aKind > 1.5 ? smoothstep(1.0, 0.35, t) : 1.0;
  // The loose strand hangs: the root turns with the head, the tip follows less.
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
  float deep = mix(0.22, 1.0, aStrand.w * aStrand.w);
  float edge = pow(1.0 - abs(dot(out3, v)), 3.0) * (0.35 + 0.65 * smoothstep(-0.2, 0.8, out3.x));
  vec3 base = mix(uGun, uSteel, 0.62 + 0.45 * aStrand.z);
  vec3 c = base * uKeyColor * (kd * 0.60 + 0.050) * deep;
  c += uKeyColor * (s1 * 0.62 + s2 * 0.26) * face * deep;
  c += uSteel * edge * 0.34 * deep;
  // The loose strand stands clear of her, so the back light finds every filament of it.
  if (aKind > 1.5) c += uSteel * (0.05 + 0.30 * s2 + 0.22 * smoothstep(0.55, 1.0, aStrand.z)) * deep;
  // The first part of a strand is skin colour, so the hairline fades in.
  if (aKind < 0.5) c = mix(uSteel * uKeyColor * (0.06 + 0.50 * smoothstep(-0.1, 1.05, dot(out3, KEY))), c, smoothstep(0.02, 0.16, t));
  c *= uPower * mix(0.35, 1.0, thin);
  c = mix(c, vec3(dot(c, vec3(0.33))) * 0.5, uOff);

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
  vec3 g = normalize(uGaze + vec3(-vSide * 0.035, 0.0, 0.0));
  vec3 gx = normalize(cross(vec3(0.0, 1.0, 0.0), g));
  vec3 gy = cross(g, gx);
  vec2 q = vec2(dot(d, gx), dot(d, gy));
  float r = length(q) / 0.47;
  if (dot(d, g) < 0.0) r = 9.0;
  float px = max(fwidth(r), 1e-4);
  float a = atan(q.y, q.x);

  // The white of the eye: grey steel, darker to the corners and under the upper lid.
  float lidShade = smoothstep(0.62, -0.10, d.y + uLid) * (0.45 + 0.55 * smoothstep(1.0, 0.35, abs(d.x)));
  vec3 n = normalize(uHead * d);
  float key = smoothstep(-0.35, 1.0, dot(n, vec3(-0.7947, 0.4768, 0.3757)));
  vec2 grain = floor(vec2(atan(d.x, d.z), asin(clamp(d.y, -1.0, 1.0))) * 46.0);
  vec3 c = uSteel * (0.07 + 0.42 * key) * lidShade * (0.90 + 0.16 * hash(grain));

  // Iris: rings of small bits around the aperture.
  float ring = floor(r * 11.0);
  float cells = 34.0 + ring * 5.0;
  float cell = hash(vec2(floor((a / 6.2832 + 0.5) * cells), ring));
  float fibre = 0.55 + 0.75 * cell;
  float band = smoothstep(uAperture, uAperture + 0.10, r) * (1.0 - smoothstep(0.62, 0.90, r));
  vec3 iris = uGun * 0.10 + mix(uIce, uHot, 0.45 + 0.4 * cell) * band * fibre * mix(0.10, 0.58, uEyes) * (0.45 + 0.55 * lidShade);
  float aperture = 1.0 - smoothstep(0.028, 0.028 + px * 1.3, abs(r - uAperture));
  iris += uHot * aperture * mix(0.10, 1.35, uEyes);
  iris *= 1.0 - (1.0 - smoothstep(uAperture - 0.05, uAperture - 0.05 + px, r)) * 0.97;
  float limbus = 1.0 - smoothstep(1.0 - px, 1.0 + px, r);
  c = mix(c, iris, limbus);
  c *= 1.0 - 0.55 * smoothstep(0.80, 0.98, r) * (1.0 - smoothstep(1.02, 1.16, r));

  // One small window of light on the wet surface.
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 ref = reflect(-v, n);
  vec2 w = vec2(ref.x + 0.52, ref.y - 0.50);
  float glint = (1.0 - smoothstep(0.09, 0.13, abs(w.x))) * (1.0 - smoothstep(0.10, 0.15, abs(w.y)));
  c += uKeyColor * glint * 0.85 * lidShade;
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
  float r = uRadius + aRing.y * (1.0 + (aPart.x < 0.5 ? level * 1.2 : 0.0)) + (aPart.x < 0.5 ? level * 0.085 : 0.0);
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
  vec3 c = mix(uGun, uSteel, 0.16 + 0.44 * edge) * (0.10 + 0.62 * sweep);
  c = mix(c, uIce * 0.95, clamp(vLevel * 1.7, 0.0, 0.92));
  if (vKind > 0.5) c = mix(mix(uGun, uSteel, 0.35) * (0.22 + 0.5 * sweep), uIce * 1.9, vLit);
  if (vKind > 1.5) {
    if (uAlert < 0.01) discard;
    // The red line draws itself from its middle.
    if (abs(vAcross.y) > uAlert) discard;
    c = uRed * 1.25;
  }
  c = mix(c, vec3(dot(c, vec3(0.33))) * 0.55, uOff);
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
    // Up and out of the skull, over the shoulder of the head, then to the tick.
    vec3 lift = vec3(to.x * 0.55, max(to.y, 0.0) * 0.35 + 1.62, 0.05);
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

export const FINAL_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uSource;
uniform sampler2D uBloom;
uniform vec3 uGround;
uniform vec3 uHaze;
uniform vec2 uCentre;
uniform float uAspect;
uniform float uBreadth;
uniform float uGlow;
in vec2 vUv;
out vec4 outColor;
vec3 toScreen(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec4 scene = texture(uSource, vUv);
  // Air behind her: a soft pool of cold light that ends well before the frame does.
  vec2 d = (vUv - uCentre) * vec2(uAspect, 1.0) / uBreadth;
  float pool = exp(-dot(d, d) * 9.0);
  vec3 back = uGround + uHaze * pool;
  vec3 c = mix(back, scene.rgb, scene.a) + texture(uBloom, vUv).rgb * uGlow;
  // Soft shoulder: paper white stays, only light sources bend.
  vec3 over = max(c - 0.72, 0.0);
  c = min(c, 0.72) + 0.28 * (1.0 - exp(-over / 0.42));
  c = toScreen(c);
  // Two fixed noise fields shifted by half a step: no banding, nothing moves.
  float n = noise(gl_FragCoord.xy) - 0.5 + noise(gl_FragCoord.yx + 37.0) - 0.5;
  outColor = vec4(c + n / 255.0, 1.0);
}
`;
