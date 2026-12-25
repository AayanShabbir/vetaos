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

export const BODY_VERT = /* glsl */ `
  ${PRECISION}
  ${STANCE}
  ${SKIN_IN}
  out vec3 vNormal;
  out vec3 vView;
  out vec3 vPlace;
  out vec4 vState;
  out vec3 vPick;
  /** Deep folds between the muscles. */
  out float vFold;
  /** Normal of the still figure, and 1 on the arm. */
  out vec4 vRest;

  void main() {
    vec3 p = position.xyz * uReach;
    p.y -= uGround;
    vec3 n = unfold(normal);
    vState = regionState(p.y, vPick);
    vPlace = p;
    vRest = vec4(n, look.x * 255.0 > 15.5 ? 1.0 : 0.0);
    vFold = look.w;
    p = stance(p, n);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    vNormal = mat3(modelViewMatrix) * n;
    vView = view.xyz;
    gl_Position = projectionMatrix * view;
  }
`;

/**
 * A matt figure, lit from one side. Its colour is data and nothing else: lighter is more recovered, orange is
 * loaded, red is injured, and slanted lines are a muscle nothing is known about.
 */
export const BODY_FRAG = /* glsl */ `
  ${PRECISION}
  ${RELIEF}
  in vec3 vNormal;
  in vec3 vView;
  in vec3 vPlace;
  in vec4 vState;
  in vec3 vPick;
  in float vFold;
  in vec4 vRest;
  uniform mat4 modelViewMatrix;
  uniform float uPicking, uPixel;
  uniform vec3 uRest, uFull, uEmber, uRed, uLine;
  out vec4 color;
  void main() {
    vec3 rest = normalize(vRest.xyz);
    float high;
    vec3 slope = relief(vPlace, rest, vRest.w, high) * uReliefOn;
    vec3 n = normalize(normalize(vNormal) - mat3(modelViewMatrix) * (slope - rest * dot(rest, slope)));
    float key = clamp(dot(n, normalize(vec3(-0.45, 0.65, 0.62))) * 0.5 + 0.5, 0.0, 1.0);
    float edge = clamp(dot(normalize(vNormal), normalize(-vView)), 0.0, 1.0);
    float shade = (0.10 + 0.90 * key * key) * mix(0.55, 1.0, smoothstep(0.38, 0.55, vFold)) * mix(0.40, 1.0, smoothstep(0.0, 0.55, edge));

    float strain = clamp(vState.x, 0.0, 1.0) * clamp(vState.z, 0.0, 1.0);
    float recovered = clamp(vState.y, 0.0, 1.0) * clamp(vState.w, 0.0, 1.0);
    vec3 skin = mix(uRest, uFull, recovered);
    skin = mix(skin, uEmber, smoothstep(0.45, 0.85, strain) * 0.85);
    // Head, hands and feet carry no value, so they are not "unknown" either.
    float unknown = (1.0 - smoothstep(0.25, 0.6, vState.z)) * (1.0 - clamp(vPick.y, 0.0, 1.0));
    float across = (vPlace.x + vPlace.y) * 5.0;
    float line = smoothstep(0.35, 0.35 + fwidth(across) * 1.5, abs(fract(across) - 0.5) * 2.0);
    skin *= mix(1.0, mix(1.0, 0.45, line), unknown);
    skin = mix(skin, uRed, clamp(vPick.z, 0.0, 1.0) * 0.8);

    float pick = clamp(vPick.x, 0.0, 1.0);
    float g = max(length(vec2(dFdx(pick), dFdy(pick))), 1e-5);
    float outline = clamp(uPixel * 0.7 + 0.5 - abs(pick - 0.5) / g, 0.0, 1.0) * step(g, 0.6) * uPicking;
    vec3 c = mix(skin * shade, uLine, outline);
    color = vec4(mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
  }
`;
