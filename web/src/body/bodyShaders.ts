import { NONE_REGION } from './bodyAsset';

const SLOTS = NONE_REGION + 1;

const PRECISION = /* glsl */ `
  precision highp float;
  precision highp int;
`;

/** Weight shift, a relaxed knee, a slight turn of the head, breath. The same sums are in bodyMotion.ts. */
const STANCE = /* glsl */ `
  float bell(float x) { return exp(-x * x); }
  uniform float uShift;
  uniform float uBreath;
  vec3 stance(vec3 p, inout vec3 n) {
    float bump = bell((p.y - 9.0) / 2.4);
    float hip = smoothstep(0.4, 9.0, p.y) * (1.0 - 0.72 * smoothstep(9.0, 14.0, p.y));
    p.y += 0.030 * uShift * p.x * bump - 0.020 * uShift * p.x * smoothstep(11.0, 13.4, p.y);
    p.x += 0.24 * hip * uShift;
    p.z += 0.30 * smoothstep(0.2, 0.9, -p.x) * bell((p.y - 5.0) / 1.9);
    float turn = 0.15 * smoothstep(14.0, 15.5, p.y);
    float c = cos(turn), s = sin(turn);
    p.xz = vec2(c * p.x + s * p.z, c * p.z - s * p.x);
    n.xz = vec2(c * n.x + s * n.z, c * n.z - s * n.x);
    float chest = bell((p.y - 12.3) / 1.3) * (1.0 - smoothstep(1.5, 2.0, abs(p.x)));
    p += n * chest * 0.055 * uBreath;
    p.y += 0.035 * uBreath * smoothstep(11.0, 13.5, p.y);
    return p;
  }
`;

const SKIN_IN = /* glsl */ `
  in vec4 position;
  in vec2 normal;
  in vec4 look;
  in vec4 region;
  in vec4 weight;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  uniform float uReach;
  uniform float uGround;
  uniform float uShell;
  uniform float uSweep;
  /** strain, recovery, known, injured */
  uniform vec4 uNow[${SLOTS}];
  uniform vec4 uWas[${SLOTS}];
  uniform float uPick[${SLOTS}];

  vec3 unfold(vec2 e) {
    vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
    return normalize(n);
  }
  /** Values above the sweep are already the new ones. */
  vec4 regionState(float y, out float pick, out float bare) {
    vec4 now = vec4(0.0), was = vec4(0.0);
    pick = 0.0;
    bare = 0.0;
    for (int i = 0; i < 4; i++) {
      int id = int(region[i] + 0.5);
      now += uNow[id] * weight[i];
      was += uWas[id] * weight[i];
      pick += uPick[id] * weight[i];
      bare += id == ${NONE_REGION} ? weight[i] : 0.0;
    }
    return mix(was, now, smoothstep(uSweep - 0.25, uSweep + 0.25, y));
  }
`;

export const BODY_VERT = /* glsl */ `
  ${PRECISION}
  ${STANCE}
  ${SKIN_IN}
  uniform int uLevel;
  // The depth pass and the skin pass must land on exactly the same depth.
  invariant gl_Position;
  out vec3 vNormal;
  out vec3 vView;
  out vec3 vPlace;
  out vec3 vCell;
  out vec4 vState;
  out vec4 vLook;
  out vec2 vPick;

  void main() {
    vec3 p = position.xyz * uReach;
    p.y -= uGround;
    vec3 n = unfold(normal);
    float pick, bare;
    vState = regionState(p.y, pick, bare);
    vPick = vec2(pick, bare);
    vPlace = p;
    // Which corner of its quad this is gives the distance to the drawn lines, so no triangle edge ever shows.
    int kind = int(look.x * 255.0 + 0.5);
    int level = uLevel;
    if (kind >= 8) { kind -= 8; level = min(level, 1); }
    vCell = vec3(1.0);
    if (level == 2) {
      vCell.x = kind == 2 ? 1.0 : (kind >= 4 ? 0.5 : 0.0);
      vCell.y = kind == 5 ? 1.0 : 0.0;
      vCell.z = kind <= 2 ? 1.0 : 0.0;
    } else {
      vCell.x = kind == 2 ? 1.0 : 0.0;
      if (level == 1) vCell.y = kind == 0 ? 1.0 : 0.0;
    }
    vLook = vec4(position.w * 2.0, look.yzw);
    p = stance(p, n);
    p += n * uShell;
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    vNormal = mat3(modelViewMatrix) * n;
    vView = view.xyz;
    gl_Position = projectionMatrix * view;
  }
`;

export const DEPTH_FRAG = /* glsl */ `
  ${PRECISION}
  out vec4 color;
  void main() { color = vec4(0.0); }
`;

const LINES = /* glsl */ `
  uniform float uPixel;
  /** Even line of "width" pixels where d = 0; melts into its own average before cells get too small to draw. */
  float wire(float d, float width) {
    float g = max(length(vec2(dFdx(d), dFdy(d))), 1e-5);
    float hit = clamp(width * 0.5 + 0.5 - d / g, 0.0, 1.0);
    float cell = 2.0 / g;
    return mix(min(width * g * 0.45, 0.20), hit, smoothstep(4.0, 11.0, cell));
  }
`;

const HEAT = /* glsl */ `
  uniform vec3 uSteel, uIce, uStrong, uEmber, uEmberHot, uRed, uWhite;
  vec3 heat(float s) {
    vec3 cold = mix(uSteel * vec3(0.72, 0.88, 1.0), uIce * vec3(0.40, 0.66, 0.92), 0.45);
    vec3 c = mix(cold, uSteel * vec3(0.96, 0.82, 0.70), smoothstep(0.06, 0.26, s));
    c = mix(c, uEmber * 0.92, smoothstep(0.20, 0.58, s));
    return mix(c, uEmberHot * 1.25, smoothstep(0.66, 1.0, s));
  }
`;

export const SURFACE_FRAG = /* glsl */ `
  ${PRECISION}
  ${LINES}
  ${HEAT}
  in vec3 vNormal;
  in vec3 vView;
  in vec3 vPlace;
  in vec3 vCell;
  in vec4 vState;
  in vec4 vLook;
  in vec2 vPick;
  uniform float uDepthMid;
  uniform float uPicking;
  uniform float uSweep;
  uniform float uSweepOn;
  uniform float uPulse;
  uniform float uPulseRing;
  uniform vec3 uHeart;
  out vec4 color;

  void main() {
    vec3 n = normalize(vNormal);
    vec3 eye = normalize(-vView);
    float facing = clamp(dot(n, eye), 0.0, 1.0);
    // On thin slivers a multisampled pixel can read a little (or far) past the triangle, so everything is held to 0..1.
    float strain = clamp(vState.x, 0.0, 1.0), known = clamp(vState.z, 0.0, 1.0), hurt = clamp(vState.w, 0.0, 1.0);
    float bare = clamp(vPick.y, 0.0, 1.0), pick = clamp(vPick.x, 0.0, 1.0);
    float light = clamp(vLook.y, 0.0, 1.0), belly = clamp(vLook.z, 0.0, 1.0), groove = clamp(vLook.w, 0.0, 1.0);
    known = mix(known, 1.0, bare);
    float solid = smoothstep(0.35, 0.75, known);

    // Farther parts are thinner and dimmer.
    float away = clamp((-vView.z - uDepthMid) / 2.6, -1.0, 1.0);
    float width = uPixel * mix(1.18, 0.72, away * 0.5 + 0.5);
    float cage = wire(vCell.x, width);
    float mid = wire(vCell.y, width * 0.8);
    float fine = wire(vCell.z, width * 0.7);

    // Fibre lines run along each muscle.
    float f = abs(fract(vLook.x / 0.085) - 0.5) * 2.0;
    float fibre = wire(1.0 - f, width * 0.8) * belly * (1.0 - bare);

    // Studio light: a high key on the left, a cold kicker from behind on the right, and shade in the grooves.
    float key = clamp(dot(n, normalize(vec3(-0.66, 0.62, 0.30))), 0.0, 1.0);
    float kick = pow(clamp(dot(n, normalize(vec3(0.92, 0.22, -0.12))), 0.0, 1.0), 1.5);
    float crease = smoothstep(0.445, 0.515, groove), ridge = smoothstep(0.53, 0.60, groove);
    crease = mix(crease, 1.0, bare * 0.7);
    light = mix(light, 1.0, bare * 0.5);
    float shade = mix(0.10, 1.0, light * light) * mix(0.20, 1.0, crease) * (1.0 + 0.8 * ridge);
    float relief = (0.030 + 1.15 * pow(key, 2.2) + 0.70 * pow(key, 8.0)) * shade;
    float fall = mix(0.55, 1.0, smoothstep(0.0, 13.0, vPlace.y)) * mix(1.0, 0.55, away * 0.5 + 0.5);

    // Lit ridges run hotter than the shaded grooves, so a loaded muscle keeps its form.
    float glow = smoothstep(0.12, 1.0, strain) * (1.0 - hurt) + hurt * 0.7;
    vec3 tint = heat(strain * mix(0.86, 1.03, smoothstep(0.0, 1.5, relief)));
    tint = mix(tint, uRed, hurt);
    float dim = mix(1.0, 0.50, uPicking * (1.0 - pick));

    float mesh = cage * 0.95 + mid * 0.32 + fine * 0.13 + fibre * (0.12 + 0.24 * glow);
    float edgeFade = smoothstep(0.02, 0.30, facing);
    vec3 lines = tint * mesh * (0.10 + 0.16 * crease + 0.90 * relief) * mix(1.05, 1.5, glow) * edgeFade;
    vec3 body = tint * relief * mix(0.30, 0.44, glow) + mix(uIce, tint, 0.35) * kick * shade * 0.15;

    // Head, hands and feet carry no numbers, so they stay quieter.
    lines *= mix(1.0, 0.75, bare);
    body *= mix(1.0, 0.65, bare);

    float rim = pow(1.0 - facing, 3.4);
    vec3 rimColor = mix(uIce * vec3(0.66, 0.88, 1.0), tint, 0.25 + 0.35 * glow);
    vec3 edge = rimColor * rim * mix(0.10, 1.0, light) * (0.35 + 0.85 * kick + 0.35 * key);

    // Not known: the skin steps back and only dots stay (drawn apart).
    vec3 sum = (lines * mix(0.05, 1.0, solid) + body * mix(0.10, 1.0, solid)) * fall + edge * mix(0.55, 1.0, solid) * fall;

    // Injured is hatched as well as red.
    float hatch = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / (uPixel * 9.0)) - 0.5) * 2.0;
    sum += uRed * hurt * smoothstep(0.72, 0.86, hatch) * 0.35 * fall;
    sum *= dim;

    // The chosen muscle: an ice line around it and brighter mesh inside.
    float around = abs(pick - 0.5);
    float g = max(length(vec2(dFdx(pick), dFdy(pick))), 1e-5);
    float outline = clamp(uPixel * 0.9 + 0.5 - around / g, 0.0, 1.0) * step(g, 0.6) * uPicking;
    sum += uWhite * mesh * pick * 0.30 * uPicking * edgeFade;
    sum = mix(sum, uIce * 1.35, outline * 0.9);

    // New data: a thin plane of light goes down the body.
    float slice = abs(vPlace.y - uSweep);
    sum += uWhite * uSweepOn * (exp(-slice * slice * 900.0) * 1.1 + exp(-slice * 5.0) * 0.10 * step(uSweep, vPlace.y));

    // Heart beat, on the chest only, at the measured rate.
    float r = distance(vPlace, uHeart);
    float off = (r - uPulseRing) / 0.10;
    float ring = exp(-off * off) * exp(-uPulseRing * 1.1);
    sum += mix(uIce, uWhite, 0.35) * uPulse * (exp(-r * r * 5.0) * 0.55 + ring * 0.35) * (0.25 + mesh);

    float cover = mix(0.18, mix(0.80, 0.88, glow), solid);
    color = vec4(sum, cover);
  }
`;

/** The far side of the mesh, seen through the body. */
export const BACK_FRAG = /* glsl */ `
  ${PRECISION}
  ${LINES}
  in vec3 vNormal;
  in vec3 vView;
  in vec3 vPlace;
  in vec3 vCell;
  in vec4 vState;
  in vec4 vLook;
  in vec2 vPick;
  uniform vec3 uCold;
  out vec4 color;
  void main() {
    float facing = clamp(abs(dot(normalize(vNormal), normalize(-vView))), 0.0, 1.0);
    float known = mix(clamp(vState.z, 0.0, 1.0), 1.0, clamp(vPick.y, 0.0, 1.0));
    float mesh = wire(vCell.x, uPixel * 0.8) + 0.25 * wire(vCell.y, uPixel * 0.6);
    float rim = pow(1.0 - facing, 2.5);
    color = vec4(uCold * (mesh * 0.11 * known + rim * 0.07) * mix(0.6, 1.0, smoothstep(0.0, 13.0, vPlace.y)), 0.0);
  }
`;

/** Cold light inside the muscles: as bright as the muscle is recovered. */
export const CORE_FRAG = /* glsl */ `
  ${PRECISION}
  in vec3 vNormal;
  in vec3 vView;
  in vec3 vPlace;
  in vec3 vCell;
  in vec4 vState;
  in vec4 vLook;
  in vec2 vPick;
  uniform vec3 uCold;
  uniform float uPixel;
  out vec4 color;
  float hash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
  void main() {
    if (vPick.y > 0.9) discard;
    float facing = clamp(dot(normalize(vNormal), normalize(-vView)), 0.0, 1.0);
    float cloud = noise(vPlace * vec3(1.7, 1.1, 1.7) + 7.0) * 0.65 + noise(vPlace * 4.1) * 0.35;
    float thick = pow(facing, 2.4) * smoothstep(0.34, 0.74, cloud) * clamp(vLook.z, 0.0, 1.0);
    float recovered = clamp(vState.y, 0.0, 1.0) * clamp(vState.z, 0.0, 1.0);
    color = vec4(uCold * thick * recovered * recovered * 1.15 * (1.0 - clamp(vPick.y, 0.0, 1.0)), 0.0);
  }
`;

export const DOT_VERT = /* glsl */ `
  ${PRECISION}
  ${STANCE}
  ${SKIN_IN}
  uniform float uPixel;
  uniform float uDepthMid;
  uniform float uDotGap;
  out float vGlow;
  void main() {
    vec3 p = position.xyz * uReach;
    p.y -= uGround;
    vec3 n = unfold(normal);
    float pick, bare;
    vec4 state = regionState(p.y, pick, bare);
    p = stance(p, n);
    vec4 view = modelViewMatrix * vec4(p + n * 0.02, 1.0);
    float facing = dot(normalize(mat3(modelViewMatrix) * n), normalize(-view.xyz));
    float unknown = 1.0 - smoothstep(0.25, 0.6, state.z);
    vGlow = unknown * smoothstep(0.0, 0.35, facing) * mix(0.35, 1.0, look.y) * mix(1.0, 1.7, pick);
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(uDotGap * 0.17, 1.6 * uPixel, 4.0 * uPixel) + 1.0;
    if (vGlow < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

export const DOT_FRAG = /* glsl */ `
  ${PRECISION}
  uniform vec3 uSteel;
  in float vGlow;
  out vec4 color;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    color = vec4(uSteel * vGlow * 0.62 * (1.0 - smoothstep(0.55, 1.0, r)), 0.0);
  }
`;

export const SCREEN_VERT = /* glsl */ `
  ${PRECISION}
  in vec2 position;
  out vec2 vUv;
  void main() {
    vUv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;

/** The room: flat dark ground, a soft light from above that dies out before it reaches the edges. */
export const ROOM_FRAG = /* glsl */ `
  ${PRECISION}
  in vec2 vUv;
  uniform vec3 uGroundColor, uCold;
  /** Where the feet and the crown are on the screen, 0..1, and width / height. */
  uniform vec4 uFigure;
  out vec4 color;
  void main() {
    float tall = uFigure.w - uFigure.y;
    vec2 p = vec2((vUv.x - uFigure.x) * uFigure.z, vUv.y - uFigure.y) / tall;
    // p.y is 0 at the feet and 1 at the crown.
    float wide = mix(0.50, 0.13, clamp(p.y / 1.35, 0.0, 1.0));
    float x = p.x / wide;
    float cone = exp(-x * x * 1.7) * smoothstep(-0.10, 0.10, p.y + 0.10 * (1.0 - x * x));
    cone *= mix(0.35, 1.0, smoothstep(0.1, 1.35, p.y));
    float haze = exp(-dot(p - vec2(0.0, 0.52), (p - vec2(0.0, 0.52)) * vec2(1.9, 1.5)));
    color = vec4(uGroundColor + uCold * (cone * 0.020 + haze * 0.012), 1.0);
  }
`;

export const FLOOR_VERT = /* glsl */ `
  ${PRECISION}
  in vec2 position;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  uniform float uFloor;
  out vec2 vAt;
  void main() {
    vAt = position * uFloor;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vAt.x, 0.0, -vAt.y, 1.0);
  }
`;

export const FLOOR_FRAG = /* glsl */ `
  ${PRECISION}
  in vec2 vAt;
  uniform vec3 uStrong, uCold, uIce, uWarm;
  uniform float uPixel;
  uniform float uTicks;
  out vec4 color;
  float grid(vec2 at, float size, float width) {
    vec2 g = at / size;
    vec2 w = fwidth(g);
    vec2 d = abs(fract(g - 0.5) - 0.5) / max(w, vec2(1e-5));
    vec2 hit = clamp(width * 0.5 + 0.5 - d, 0.0, 1.0);
    // A grid seen from the side turns to moire; each direction fades on its own before that.
    hit = mix(min(width * w, vec2(0.35)), hit, smoothstep(vec2(0.30), vec2(0.12), w));
    return max(hit.x, hit.y);
  }
  float band(float d, float width) {
    float w = max(fwidth(d), 1e-5);
    return clamp(width * 0.5 + 0.5 - abs(d) / w, 0.0, 1.0) * smoothstep(1.2, 0.3, w);
  }
  void main() {
    float r = length(vAt);
    float fall = exp(-r * r / 95.0);
    float lines = grid(vAt, 1.0, uPixel) * 0.11 + grid(vAt, 5.0, uPixel) * 0.20;
    float turn = atan(vAt.x, vAt.y) / 6.2831853 + 0.5;
    float ring = band(r - 4.6, uPixel * 1.4) + 0.45 * band(r - 4.95, uPixel);
    float tick = abs(fract(turn * 72.0) - 0.5) * 2.0;
    float major = step(0.86, abs(fract(turn * 12.0) - 0.5) * 2.0);
    float tw = fwidth(turn * 72.0) * 2.0 + 1e-5;
    float ticks = smoothstep(0.94 - tw, 0.94, tick) * step(4.95, r) * step(r, mix(5.12, 5.34, major)) * smoothstep(0.8, 0.2, tw);
    vec2 under = vAt * vec2(0.44, 0.72);
    float shade = exp(-dot(under, under));
    vec3 pool = uWarm * exp(-r * r / 7.0) * 0.05 + uCold * exp(-r * r / 22.0) * 0.060;
    vec3 sum = uStrong * lines * fall * (1.0 - 0.6 * shade) + uIce * (ring * 0.20 + ticks * 0.16) + pool * (1.0 - 0.75 * shade);
    color = vec4(sum, 0.0);
  }
`;

/** The sweep: a flat ring of light at the height the new data has reached. */
export const SWEEP_VERT = /* glsl */ `
  ${PRECISION}
  in vec2 position;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  uniform float uSweep;
  out vec2 vAt;
  void main() {
    vAt = position * 4.2;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vAt.x, uSweep, -vAt.y, 1.0);
  }
`;
export const SWEEP_FRAG = /* glsl */ `
  ${PRECISION}
  in vec2 vAt;
  uniform vec3 uIce;
  uniform float uSweepOn;
  uniform float uPixel;
  out vec4 color;
  void main() {
    float r = length(vAt);
    float w = max(fwidth(r), 1e-5);
    float rim = clamp(uPixel * 0.7 + 0.5 - abs(r - 4.0) / w, 0.0, 1.0);
    color = vec4(uIce * uSweepOn * (rim * 0.55 + 0.045 * smoothstep(4.0, 1.0, r) * step(r, 4.0)), 0.0);
  }
`;

/** Gauge rungs. Each corner knows its screen place, so rungs stay sharp on whole pixels. */
export const GAUGE_VERT = /* glsl */ `
  ${PRECISION}
  in vec2 position;
  in vec4 paint;
  out vec4 vPaint;
  void main() {
    vPaint = paint;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`;
export const GAUGE_FRAG = /* glsl */ `
  ${PRECISION}
  in vec4 vPaint;
  out vec4 color;
  void main() { color = vec4(vPaint.rgb * vPaint.a, 0.0); }
`;

export const DOWN_FRAG = /* glsl */ `
  ${PRECISION}
  in vec2 vUv;
  uniform sampler2D tMap;
  uniform vec2 uTexel;
  uniform float uKnee;
  out vec4 color;
  vec3 tap(vec2 o) {
    vec3 c = min(texture(tMap, vUv + o * uTexel).rgb, vec3(6.0));
    // First step only: keep what is bright, and weigh down single hot pixels so nothing sparkles.
    float b = max(c.r, max(c.g, c.b));
    float keep = uKnee > 0.0 ? smoothstep(uKnee * 0.35, uKnee, b) / (1.0 + b) : 1.0;
    return c * keep;
  }
  void main() {
    vec3 sum = tap(vec2(0.0)) * 4.0;
    sum += tap(vec2(-1.0, -1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0, 1.0));
    color = vec4(sum / 8.0, 1.0);
  }
`;

export const UP_FRAG = /* glsl */ `
  ${PRECISION}
  in vec2 vUv;
  uniform sampler2D tMap;
  uniform sampler2D tBase;
  uniform vec2 uTexel;
  uniform float uSpread;
  out vec4 color;
  void main() {
    vec3 s = vec3(0.0);
    for (int i = -1; i <= 1; i++)
      for (int j = -1; j <= 1; j++)
        s += texture(tMap, vUv + vec2(i, j) * uTexel).rgb * float((2 - abs(i)) * (2 - abs(j)));
    color = vec4(texture(tBase, vUv).rgb + s / 16.0 * uSpread, 1.0);
  }
`;

export const FINISH_FRAG = /* glsl */ `
  ${PRECISION}
  in vec2 vUv;
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uPixel;
  uniform float uBloom;
  out vec4 color;
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  void main() {
    vec3 c = texture(tScene, vUv).rgb + texture(tBloom, vUv).rgb * uBloom;
    // Soft shoulder on the brightest channel, so ember stays ember instead of going yellow, then white.
    float top = max(c.r, max(c.g, c.b));
    float knee = top < 0.6 ? top : 0.6 + 0.4 * (1.0 - exp(-(top - 0.6) / 0.4));
    c *= knee / max(top, 1e-5);
    c = mix(c, vec3(knee), 0.10 * smoothstep(0.8, 2.4, top));
    // 3% scanlines, on whole pixels, and only where there is light.
    float row = mod(floor(gl_FragCoord.y / max(1.0, floor(uPixel + 0.5))), 3.0);
    c *= 1.0 - 0.03 * step(2.0, row) - 0.01 * step(1.0, row);
    c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    // Still grain: hides banding, never moves.
    float grain = hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 71.7) - 1.0;
    c += grain * (1.1 / 255.0 + 0.012 * c * (1.0 - c));
    color = vec4(c, 1.0);
  }
`;
