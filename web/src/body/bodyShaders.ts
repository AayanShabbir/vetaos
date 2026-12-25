import { NONE_REGION } from './bodyAsset';
import { RELIEF_SLOPE } from './bodyRelief';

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
  /** strain, recovery, is strain known, is recovery known */
  uniform vec4 uNow[${SLOTS}];
  uniform vec4 uWas[${SLOTS}];
  /** injured now, injured before */
  uniform vec2 uHurt[${SLOTS}];
  uniform float uPick[${SLOTS}];

  vec3 unfold(vec2 e) {
    vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
    if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
    return normalize(n);
  }
  /** Values above the sweep are already the new ones. "marks" is chosen, bare, injured. */
  vec4 regionState(float y, out vec3 marks) {
    vec4 now = vec4(0.0), was = vec4(0.0);
    vec2 hurt = vec2(0.0);
    marks = vec3(0.0);
    for (int i = 0; i < 4; i++) {
      int id = int(region[i] + 0.5);
      // Only known values count: next to an unknown muscle a value must not fade as if that one were 0.
      vec4 a = uNow[id], b = uWas[id];
      now += vec4(a.xy * a.zw, a.zw) * weight[i];
      was += vec4(b.xy * b.zw, b.zw) * weight[i];
      hurt += uHurt[id] * weight[i];
      marks.x += uPick[id] * weight[i];
      marks.y += id == ${NONE_REGION} ? weight[i] : 0.0;
    }
    float passed = smoothstep(uSweep - 0.25, uSweep + 0.25, y);
    marks.z = mix(hurt.y, hurt.x, passed);
    now.xy /= max(now.zw, vec2(1e-3));
    was.xy /= max(was.zw, vec2(1e-3));
    return mix(was, now, passed);
  }
`;

/** Light that hot muscles throw on what is near them. Positions are for the left side; each has a mirror twin. */
export const EMITTERS = 16;
const SPILL = /* glsl */ `
  uniform vec4 uEmit[${EMITTERS}];
  uniform vec3 uEmitColor[${EMITTERS}];
  vec3 spill(vec3 p, vec3 n, float wrap, float soft) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < ${EMITTERS}; i++) {
      if (uEmit[i].w <= 0.0) break;
      for (int s = 0; s < 2; s++) {
        vec3 d = uEmit[i].xyz * vec3(s == 0 ? 1.0 : -1.0, 1.0, 1.0) - p;
        float r2 = dot(d, d);
        float toward = max(dot(n, d) / sqrt(r2 + 1e-4) * (1.0 - wrap) + wrap, 0.0);
        sum += uEmitColor[i] * uEmit[i].w * toward / (r2 + soft);
      }
    }
    return sum;
  }
`;

export const BODY_VERT = /* glsl */ `
  ${PRECISION}
  ${STANCE}
  ${SKIN_IN}
  ${SPILL}
  uniform int uLevel;
  // The depth pass and the skin pass must land on exactly the same depth.
  invariant gl_Position;
  out vec3 vNormal;
  out vec3 vView;
  out vec3 vPlace;
  out vec3 vCell;
  out vec4 vState;
  out vec4 vLook;
  out vec3 vPick;
  /** Normal of the still figure, and 1 on the arm. */
  out vec4 vRest;
  out vec3 vSpill;

  void main() {
    vec3 p = position.xyz * uReach;
    p.y -= uGround;
    vec3 n = unfold(normal);
    vState = regionState(p.y, vPick);
    vPlace = p;
    vSpill = uShell == 0.0 ? spill(p, n, 0.25, 0.30) : vec3(0.0);
    // Which corner of its quad this is gives the distance to the drawn lines, so no triangle edge ever shows.
    int kind = int(look.x * 255.0 + 0.5);
    int level = uLevel;
    vRest = vec4(n, kind >= 16 ? 1.0 : 0.0);
    if (kind >= 16) kind -= 16;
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

/** The relief map: six flat views of the left half in one picture. Red and green are its slope, blue its height. */
const RELIEF = /* glsl */ `
  uniform sampler2D tRelief;
  /** Where the origin of each view lies in the picture, in texels. */
  uniform vec2 uChart[6];
  uniform vec3 uReliefSize;
  uniform float uReliefOn;
  uniform float uGround;
  vec3 tap(int chart, vec2 at) {
    vec3 t = texture(tRelief, (uChart[chart] + vec2(at.x, -at.y) * uReliefSize.z) / uReliefSize.xy).rgb;
    return t * 255.0 / 127.0 - 128.0 / 127.0;
  }
  /** Slope of the relief in the space of the still figure, and its height in "high" (-1..1). */
  vec3 relief(vec3 p, vec3 n, float arm, out float high) {
    float side = p.x < 0.0 ? -1.0 : 1.0;
    vec3 q = vec3(p.x * side, p.y + uGround, p.z);
    vec3 m = vec3(n.x * side, n.y, n.z);
    vec3 w = m * m;
    w *= w;
    float total = w.x + w.z + 0.02;
    vec3 a = tap(m.z > 0.0 ? 0 : 1, q.xy);
    vec3 b = mix(tap(m.x > 0.0 ? 2 : 3, q.zy), tap(m.x > 0.0 ? 4 : 5, q.zy), smoothstep(0.45, 0.55, arm));
    high = (a.b * w.z + b.b * w.x) / total;
    return (vec3(a.r * side, a.g, 0.0) * w.z + vec3(0.0, b.g, b.r) * w.x) / total * ${RELIEF_SLOPE.toFixed(2)};
  }
`;

const NOISE = /* glsl */ `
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
`;

const SURFACE_IN = /* glsl */ `
  in vec3 vNormal;
  in vec3 vView;
  in vec3 vPlace;
  in vec3 vCell;
  in vec4 vState;
  in vec4 vLook;
  in vec3 vPick;
  in vec4 vRest;
  in vec3 vSpill;
`;

export const SURFACE_FRAG = /* glsl */ `
  ${PRECISION}
  ${LINES}
  ${HEAT}
  ${RELIEF}
  ${NOISE}
  ${SURFACE_IN}
  uniform mat4 modelViewMatrix;
  uniform float uDepthMid;
  uniform float uPicking;
  uniform float uSweep;
  uniform float uSweepOn;
  uniform float uPulse;
  uniform float uPulseRing;
  uniform vec3 uHeart;
  out vec4 color;

  void main() {
    // The thin forms (tendons, veins, muscle grain) bend the light, not the outline.
    vec3 rest = normalize(vRest.xyz);
    float high;
    vec3 slope = relief(vPlace, rest, vRest.w, high) * uReliefOn;
    vec3 smoothN = normalize(vNormal);
    vec3 n = normalize(smoothN - mat3(modelViewMatrix) * (slope - rest * dot(rest, slope)));
    vec3 eye = normalize(-vView);
    float facing = clamp(dot(smoothN, eye), 0.0, 1.0);
    // On thin slivers a multisampled pixel can read a little (or far) past the triangle, so everything is held to 0..1.
    float strain = clamp(vState.x, 0.0, 1.0), known = clamp(vState.z, 0.0, 1.0), hurt = clamp(vPick.z, 0.0, 1.0);
    float bare = clamp(vPick.y, 0.0, 1.0), pick = clamp(vPick.x, 0.0, 1.0);
    float light = clamp(vLook.y, 0.0, 1.0), belly = clamp(vLook.z, 0.0, 1.0), groove = clamp(vLook.w, 0.0, 1.0);
    float solid = smoothstep(0.35, 0.75, max(max(known, hurt), bare));

    // Studio light: a high key on the left, a cold kicker from behind on the right, and shade in the grooves.
    float key = clamp(dot(n, normalize(vec3(-0.62, 0.62, 0.42))), 0.0, 1.0);
    float kick = pow(clamp(dot(n, normalize(vec3(0.90, 0.24, -0.16))), 0.0, 1.0), 1.5);
    float shine = pow(clamp(dot(n, normalize(normalize(vec3(-0.62, 0.62, 0.42)) + eye)), 0.0, 1.0), 26.0);
    float crease = smoothstep(0.40, 0.52, groove), ridge = smoothstep(0.52, 0.62, groove);
    float shade = mix(0.12, 1.0, light * light) * mix(0.22, 1.0, crease) * (1.0 + 0.9 * ridge) * (1.0 + 0.5 * high);
    float relief = (0.035 + 1.05 * pow(key, 1.9) + 0.65 * shine) * shade;
    // Farther parts are thinner and dimmer.
    float away = clamp((-vView.z - uDepthMid) / 2.6, -1.0, 1.0) * 0.5 + 0.5;
    float fall = mix(0.62, 1.0, smoothstep(0.0, 13.0, vPlace.y)) * mix(1.0, 0.55, away);

    // Contour lines: fine and hot where light meets the edge of a form, wider and quiet where it does not.
    float rim = pow(1.0 - facing, 3.0);
    float lit = clamp(relief * 1.1 + rim * (0.35 + 0.9 * kick), 0.0, 1.0);
    float width = uPixel * mix(1.12, 0.66, lit) * mix(1.12, 0.80, away);
    float cage = wire(vCell.x, width);
    float mid = wire(vCell.y, width * 0.85);
    float fine = wire(vCell.z, width * 0.75);
    // Fibre lines run along each muscle.
    float f = abs(fract(vLook.x / 0.085) - 0.5) * 2.0;
    float fibre = wire(1.0 - f, width * 0.8) * belly * (1.0 - bare);

    // Lit ridges run hotter than the shaded grooves, so a loaded muscle keeps its form.
    float glow = smoothstep(0.12, 1.0, strain) * (1.0 - hurt) + hurt * 0.7;
    vec3 tint = heat(strain * mix(0.86, 1.03, smoothstep(0.0, 1.5, relief)));
    tint = mix(tint, uRed, hurt);
    float mesh = cage + mid * 0.30 + fine * 0.12 + fibre * (0.10 + 0.20 * glow);
    float edgeFade = smoothstep(0.02, 0.25, facing);
    vec3 lines = mix(tint, uEmberHot * 1.35, 0.55 * glow * lit * (1.0 - hurt)) * mesh * (0.09 + 0.12 * crease + 1.10 * relief + 0.9 * lit * lit) * mix(1.0, 1.45, glow) * edgeFade;
    vec3 body = tint * relief * mix(0.36, 0.17 + 0.13 * smoothstep(0.1, 0.9, relief), glow) + mix(uIce, tint, 0.35) * kick * shade * 0.16;

    // Hot muscles glow from inside: deepest where the belly is thick and the eye looks straight in.
    float depth = noise(vPlace * vec3(1.9, 1.2, 1.9) + 3.0) * 0.6 + noise(vPlace * 4.6) * 0.4;
    float ember = glow * glow * (0.10 + 0.90 * belly * belly) * pow(facing, 2.0) * (0.15 + 2.2 * depth * depth * depth);
    body += mix(tint, uEmber, 0.35 * (1.0 - hurt)) * ember * 0.42 * mix(0.45, 1.0, crease);
    // And light their neighbours.
    vec3 near = vSpill * (1.0 - 0.85 * glow) * (0.35 + 0.65 * light) * (0.55 + 0.9 * high * uReliefOn + 0.35 * crease);
    body += near * (0.22 + 0.55 * mesh);

    vec3 rimColor = mix(uIce * vec3(0.66, 0.88, 1.0), tint, 0.20 + 0.45 * glow);
    vec3 edge = rimColor * rim * mix(0.12, 1.0, light) * (0.40 + 1.0 * kick + 0.45 * key);

    // Not known: the skin steps back and only dots stay (drawn apart).
    vec3 sum = (lines * mix(0.05, 1.0, solid) + body * mix(0.10, 1.0, solid) + edge * mix(0.55, 1.0, solid)) * fall;

    // Injured is hatched as well as red.
    float hatch = abs(fract((gl_FragCoord.x + gl_FragCoord.y) / (uPixel * 9.0)) - 0.5) * 2.0;
    sum += uRed * hurt * smoothstep(0.72, 0.86, hatch) * 0.35 * fall;
    sum *= mix(1.0, 0.50, uPicking * (1.0 - pick));

    // The chosen muscle: an ice line around it and brighter mesh inside.
    float around = abs(pick - 0.5);
    float g = max(length(vec2(dFdx(pick), dFdy(pick))), 1e-5);
    float outline = clamp(uPixel * 0.9 + 0.5 - around / g, 0.0, 1.0) * step(g, 0.6) * uPicking;
    sum += uWhite * mesh * pick * 0.26 * uPicking * edgeFade;
    sum = mix(sum, uIce * 1.35, outline * 0.9);

    // New data: a thin plane of light goes down the body.
    float slice = abs(vPlace.y - uSweep);
    sum += uWhite * uSweepOn * (exp(-slice * slice * 900.0) * 1.1 + exp(-slice * 5.0) * 0.10 * step(uSweep, vPlace.y));

    // Heart beat, on the chest only, at the measured rate.
    float r = distance(vPlace, uHeart);
    float off = (r - uPulseRing) / 0.10;
    float ring = exp(-off * off) * exp(-uPulseRing * 1.1);
    sum += mix(uIce, uWhite, 0.35) * uPulse * (exp(-r * r * 5.0) * 0.55 + ring * 0.35) * (0.25 + mesh);

    // The skin is glass: the cold inside shows through its middle, less through its edges and through heat.
    float glass = mix(0.42, 0.66, glow) + 0.25 * rim;
    color = vec4(sum, mix(0.18, clamp(glass, 0.0, 0.92), solid));
  }
`;

/** The far side of the mesh, seen through the body. */
/** An anatomical plate: matt grey under one soft light, colour only where a muscle is loaded. */
export const PLATE_FRAG = /* glsl */ `
  ${PRECISION}
  ${RELIEF}
  ${SURFACE_IN}
  uniform mat4 modelViewMatrix;
  uniform float uPicking, uPixel;
  uniform vec3 uRed;
  out vec4 color;
  void main() {
    vec3 rest = normalize(vRest.xyz);
    float high;
    vec3 slope = relief(vPlace, rest, vRest.w, high) * uReliefOn;
    vec3 n = normalize(normalize(vNormal) - mat3(modelViewMatrix) * (slope - rest * dot(rest, slope)));
    float key = clamp(dot(n, normalize(vec3(-0.45, 0.65, 0.62))) * 0.5 + 0.5, 0.0, 1.0);
    float edge = clamp(dot(normalize(vNormal), normalize(-vView)), 0.0, 1.0);
    float shade = (0.05 + 0.62 * key * key) * mix(0.55, 1.0, smoothstep(0.38, 0.55, vLook.w)) * mix(0.35, 1.0, smoothstep(0.0, 0.55, edge));
    float strain = clamp(vState.x, 0.0, 1.0), pick = clamp(vPick.x, 0.0, 1.0);
    vec3 skin = mix(vec3(0.60), vec3(0.86, 0.36, 0.13), smoothstep(0.45, 0.85, strain) * 0.85);
    skin = mix(skin, uRed, clamp(vPick.z, 0.0, 1.0) * 0.8);
    float g = max(length(vec2(dFdx(pick), dFdy(pick))), 1e-5);
    float outline = clamp(uPixel * 0.7 + 0.5 - abs(pick - 0.5) / g, 0.0, 1.0) * step(g, 0.6) * uPicking;
    color = vec4(mix(skin * shade, vec3(0.92), outline), 1.0);
  }
`;

export const BACK_FRAG = /* glsl */ `
  ${PRECISION}
  ${LINES}
  ${SURFACE_IN}
  uniform vec3 uCold;
  out vec4 color;
  void main() {
    float facing = clamp(abs(dot(normalize(vNormal), normalize(-vView))), 0.0, 1.0);
    float known = max(max(clamp(vState.z, 0.0, 1.0), clamp(vPick.y, 0.0, 1.0)), clamp(vPick.z, 0.0, 1.0));
    float mesh = wire(vCell.x, uPixel * 0.7) + 0.25 * wire(vCell.y, uPixel * 0.6);
    float rim = pow(1.0 - facing, 2.5);
    color = vec4(uCold * (mesh * 0.13 * known + rim * 0.10) * mix(0.6, 1.0, smoothstep(0.0, 13.0, vPlace.y)), 0.0);
  }
`;

/** Cold light inside the muscles, as bright as the muscle is recovered. The ray goes on into the body, so it has depth. */
export const CORE_FRAG = /* glsl */ `
  ${PRECISION}
  ${NOISE}
  ${SURFACE_IN}
  uniform vec3 uCold, uIce;
  uniform vec3 uEye;
  uniform float uTime;
  out vec4 color;
  const int STEPS = 6;
  void main() {
    float bare = clamp(vPick.y, 0.0, 1.0);
    if (bare > 0.9) discard;
    float facing = clamp(dot(normalize(vNormal), normalize(-vView)), 0.0, 1.0);
    vec3 dir = normalize(vPlace - uEye);
    float reach = 1.5 * facing / float(STEPS);
    // A still offset for each pixel hides the steps.
    float start = 0.25 + 0.5 * hash(vec3(gl_FragCoord.xy, 3.0));
    float cloud = 0.0, thread = 0.0;
    for (int i = 0; i < STEPS; i++) {
      float at = (float(i) + start) * reach;
      vec3 p = vPlace + dir * at + vec3(0.0, -0.035 * uTime, 0.0);
      float fade = exp(-at * 1.5);
      cloud += smoothstep(0.42, 0.80, noise(p * vec3(1.5, 0.95, 1.5) + 7.0)) * fade;
    }
    cloud /= float(STEPS);
    // Fine cold strands on three sheets, one behind the other: they slide against each other as the figure turns.
    for (int i = 0; i < 3; i++) {
      float at = (0.10 + 0.34 * float(i)) * facing;
      vec3 p = vPlace + dir * at + vec3(0.0, -0.035 * uTime, 0.0);
      float web = abs(noise(p * vec3(3.6, 0.62, 3.6) + noise(p * vec3(1.6, 0.8, 1.6)) * 0.7 + float(i) * 9.0) - 0.5);
      float w = max(fwidth(web) * 1.2, 0.030);
      thread += smoothstep(w, 0.0, web) * exp(-at * 1.4) * 0.33;
    }
    float recovered = clamp(vState.y, 0.0, 1.0) * clamp(vState.w, 0.0, 1.0);
    float inside = pow(facing, 1.5) * (0.35 + 0.65 * clamp(vLook.z, 0.0, 1.0)) * (1.0 - bare);
    vec3 sum = uCold * (0.10 + 3.0 * cloud) + uIce * thread * 1.15;
    color = vec4(sum * inside * recovered * recovered, 0.0);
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
  out float vBlind;
  void main() {
    vec3 p = position.xyz * uReach;
    p.y -= uGround;
    vec3 n = unfold(normal);
    vec3 marks;
    vec4 state = regionState(p.y, marks);
    p = stance(p, n);
    vec4 view = modelViewMatrix * vec4(p + n * 0.02, 1.0);
    float facing = dot(normalize(mat3(modelViewMatrix) * n), normalize(-view.xyz));
    // Steel dots: strain is not known. Blue dots on a drawn muscle: only its recovery is not known.
    float unknown = 1.0 - smoothstep(0.25, 0.6, max(state.z, marks.z));
    float blind = (1.0 - smoothstep(0.25, 0.6, state.w)) * (1.0 - unknown);
    vGlow = max(unknown, blind) * smoothstep(0.0, 0.35, facing) * mix(0.35, 1.0, look.y) * mix(1.0, 1.7, marks.x);
    vBlind = blind / max(unknown + blind, 1e-3);
    gl_Position = projectionMatrix * view;
    gl_PointSize = clamp(uDotGap * 0.17, 1.6 * uPixel, 4.0 * uPixel) + 1.0;
    if (vGlow < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }
`;

export const DOT_FRAG = /* glsl */ `
  ${PRECISION}
  uniform vec3 uSteel, uIce;
  in float vGlow;
  in float vBlind;
  out vec4 color;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    color = vec4(mix(uSteel * 0.62, uIce * 0.85, vBlind) * vGlow * (1.0 - smoothstep(0.55, 1.0, r)), 0.0);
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

/** The room: flat dark ground and a little haze behind the figure. */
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
    float haze = exp(-dot(p - vec2(0.0, 0.52), (p - vec2(0.0, 0.52)) * vec2(1.9, 1.5)));
    color = vec4(uGroundColor + uCold * haze * 0.016, 1.0);
  }
`;

/** The projector: a cone of light from above that ends in the ring on the floor. y is the share of its height. */
export const CONE = { top: 19, foot: 4.6, crown: 2.55 } as const;
export const CONE_VERT = /* glsl */ `
  ${PRECISION}
  in vec3 position;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  out vec3 vAt;
  void main() {
    float r = mix(${CONE.foot.toFixed(2)}, ${CONE.crown.toFixed(2)}, position.y);
    vAt = vec3(position.x * r, position.y * ${CONE.top.toFixed(1)}, position.z * r);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vAt, 1.0);
  }
`;
export const CONE_FRAG = /* glsl */ `
  ${PRECISION}
  ${NOISE}
  in vec3 vAt;
  uniform vec3 uCold, uIce;
  uniform vec3 uEye;
  uniform vec3 uWarm;
  uniform float uTime;
  /** 1 for the far wall with the whole volume, 0 for the near wall alone. */
  uniform float uVolume;
  out vec4 color;
  const int STEPS = 12;
  float radius(float y) { return mix(${CONE.foot.toFixed(2)}, ${CONE.crown.toFixed(2)}, y / ${CONE.top.toFixed(1)}); }
  /** Thin wall of light that rises from the ring and dies out. */
  float wall(vec3 p) {
    float turn = atan(p.x, p.z);
    float comb = noise(vec3(turn * 34.0, 0.0, 2.0)) * 0.6 + noise(vec3(turn * 90.0, 0.0, 5.0)) * 0.4;
    float tall = mix(0.35, 1.7, comb * comb);
    return exp(-p.y / tall) * (0.25 + 1.2 * comb * comb);
  }
  void main() {
    vec3 dir = normalize(vAt - uEye);
    float graze = 1.0 / (0.35 + abs(dot(normalize(vec3(vAt.x, 0.6, vAt.z)), dir)));
    float near = wall(vAt) * (uVolume > 0.5 ? 0.050 : 0.026) * graze;
    float haze = 0.0;
    if (uVolume > 0.5) {
      // Where the ray came in: the other root of the cone.
      float k = (${CONE.crown.toFixed(2)} - ${CONE.foot.toFixed(2)}) / ${CONE.top.toFixed(1)};
      float r0 = radius(vAt.y);
      float a = dot(dir.xz, dir.xz) - k * k * dir.y * dir.y;
      float b = dot(vAt.xz, dir.xz) - k * dir.y * r0;
      float chord = clamp(2.0 * b / max(a, 1e-4), 0.0, 12.0);
      float start = 0.25 + 0.5 * hash(vec3(gl_FragCoord.xy, 5.0));
      for (int i = 0; i < STEPS; i++) {
        vec3 p = vAt - dir * chord * (float(i) + start) / float(STEPS);
        float r = length(p.xz) / radius(p.y);
        float ray = noise(vec3(p.x, p.z, 0.0) / radius(p.y) * 7.0 + vec3(0.0, 0.0, uTime * 0.05));
        ray = 0.45 + 1.3 * smoothstep(0.45, 0.85, ray);
        haze += (1.0 - smoothstep(0.80, 1.0, r)) * (0.45 + 0.9 * smoothstep(0.45, 0.95, r)) * ray;
      }
      haze *= chord / float(STEPS) * mix(0.55, 1.0, smoothstep(2.0, ${CONE.top.toFixed(1)}, vAt.y)) * smoothstep(0.0, 1.2, vAt.y + 0.6);
      haze *= 1.0 - smoothstep(${(CONE.top - 2.5).toFixed(1)}, ${CONE.top.toFixed(1)}, vAt.y) * 0.6;
    }
    color = vec4(uCold * haze * 0.0115 + (uCold * 1.4 + uWarm * 0.5) * near, 0.0);
  }
`;

/** Dust in the beam. It rises slowly and takes the colour of the muscles it passes. */
export const DUST_VERT = /* glsl */ `
  ${PRECISION}
  ${SPILL}
  in vec4 position;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  uniform vec3 uCold, uIce;
  uniform float uTime, uPixel, uDepthMid;
  out vec3 vColor;
  void main() {
    float up = fract(position.y + uTime * mix(0.004, 0.011, position.w));
    float y = up * ${(CONE.top - 1).toFixed(1)};
    float r = mix(${CONE.foot.toFixed(2)}, ${CONE.crown.toFixed(2)}, up) * 0.96 * sqrt(position.x);
    float turn = position.z * 6.2831853 + 0.16 * sin(uTime * 0.11 + position.w * 40.0) + uTime * 0.012;
    vec3 p = vec3(sin(turn) * r, y, cos(turn) * r);
    p.xz += 0.10 * vec2(sin(uTime * 0.23 + position.x * 60.0), cos(uTime * 0.19 + position.z * 60.0));
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    float close = clamp((view.z + uDepthMid) / 4.6, -1.0, 1.0) * 0.5 + 0.5;
    float ends = smoothstep(0.0, 0.05, up) * smoothstep(1.0, 0.86, up);
    float size = mix(0.6, 1.7, position.w * position.w * position.w) * mix(0.7, 1.3, close);
    vColor = (mix(uCold, uIce, position.w) * mix(0.05, 0.22, close) + spill(p, vec3(0.0, 1.0, 0.0), 1.0, 0.35) * 0.9) * ends;
    gl_Position = projectionMatrix * view;
    gl_PointSize = size * uPixel + 1.0;
  }
`;
export const DUST_FRAG = /* glsl */ `
  ${PRECISION}
  in vec3 vColor;
  out vec4 color;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    color = vec4(vColor * (1.0 - smoothstep(0.35, 1.0, r)), 0.0);
  }
`;

export const FLOOR_VERT = /* glsl */ `
  ${PRECISION}
  ${SPILL}
  in vec2 position;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  uniform float uFloor;
  out vec2 vAt;
  out vec3 vHeat;
  void main() {
    // Corners sit close together under the figure and far apart at the rim.
    vAt = position * (0.25 + 0.75 * dot(position, position)) * uFloor;
    // The light comes from high up; the figure is pulled down a little so the floor still tells which side is hot.
    vHeat = vec3(0.0);
    vec3 p = vec3(vAt.x, 0.0, -vAt.y);
    for (int i = 0; i < ${EMITTERS}; i++) {
      if (uEmit[i].w <= 0.0) break;
      for (int s = 0; s < 2; s++) {
        vec3 e = uEmit[i].xyz * vec3(s == 0 ? 1.0 : -1.0, 0.42, 1.0);
        vec3 d = e - p;
        float r2 = dot(d, d);
        vHeat += uEmitColor[i] * uEmit[i].w * (0.35 + e.y) / (r2 * r2 + 4.0) * 26.0;
      }
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

export const FLOOR_FRAG = /* glsl */ `
  ${PRECISION}
  in vec2 vAt;
  in vec3 vHeat;
  uniform vec3 uStrong, uCold, uIce;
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
    vec3 pool = vHeat * 0.11 * (0.30 + 0.70 * shade) + uCold * exp(-r * r / 22.0) * 0.060;
    vec3 sum = (uStrong * fall * (1.0 - 0.6 * shade) + vHeat * 1.6) * lines + uIce * (ring * 0.20 + ticks * 0.16) + pool * (1.0 - 0.75 * shade);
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
