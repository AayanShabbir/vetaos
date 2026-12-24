/** Pure globe math shared by the 3D planet and the flat pins, lines and labels drawn over it. */
export interface LatLon {
  lat: number;
  lon: number;
}

export type Vec3 = readonly [number, number, number];

export interface GlobeFrame {
  width: number;
  height: number;
  /** Planet center on screen. */
  cx: number;
  cy: number;
  /** Planet radius on screen. */
  radius: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
  visible: boolean;
}

export const GLOBE_FOV = 28;
const RAD = Math.PI / 180;

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];

/** Unit vector in the same frame as THREE.SphereGeometry with an equirectangular texture. */
export function toVector({ lat, lon }: LatLon): Vec3 {
  const c = Math.cos(lat * RAD);
  return [c * Math.cos(lon * RAD), Math.sin(lat * RAD), -c * Math.sin(lon * RAD)];
}

export function toLatLon(v: Vec3): LatLon {
  const length = Math.hypot(v[0], v[1], v[2]) || 1;
  return { lat: Math.asin(v[1] / length) / RAD, lon: Math.atan2(-v[2], v[0]) / RAD };
}

export function midpoint(a: LatLon, b: LatLon): LatLon {
  const va = toVector(a);
  const vb = toVector(b);
  return toLatLon([va[0] + vb[0], va[1] + vb[1], va[2] + vb[2]]);
}

function focal(height: number): number {
  return height / 2 / Math.tan((GLOBE_FOV / 2) * RAD);
}

/** Camera distance, in planet radii, that gives the planet this on-screen radius. */
export function cameraDistance(frame: GlobeFrame): number {
  return Math.hypot(focal(frame.height) / frame.radius, 1);
}

/** Projects a point `altitude` planet radii above the ground. */
export function project(point: Vec3, altitude: number, view: LatLon, frame: GlobeFrame): ScreenPoint {
  const camera = toVector(view);
  const distance = cameraDistance(frame);
  const right: Vec3 = [Math.sin(-view.lon * RAD) , 0, -Math.cos(view.lon * RAD)];
  const up: Vec3 = [
    camera[1] * right[2] - camera[2] * right[1],
    camera[2] * right[0] - camera[0] * right[2],
    camera[0] * right[1] - camera[1] * right[0],
  ];
  const p = scale(point, 1 + altitude);
  const depth = distance - dot(p, camera);
  const k = focal(frame.height) / depth;
  // Hidden when the straight line from the camera to the point passes through the planet.
  const c = scale(camera, distance);
  const d: Vec3 = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
  const t = -dot(c, d) / dot(d, d);
  const nearest: Vec3 = [c[0] + d[0] * t, c[1] + d[1] * t, c[2] + d[2] * t];
  const visible = t >= 1 || dot(nearest, nearest) >= 1;
  return { x: frame.cx + dot(p, right) * k, y: frame.cy - dot(p, up) * k, visible };
}

/** SVG path of a raised great-circle line; the part behind the planet is left out. */
export function arcPath(from: LatLon, to: LatLon, view: LatLon, frame: GlobeFrame, steps = 56): string {
  const a = toVector(from);
  const b = toVector(to);
  const angle = Math.acos(Math.min(1, Math.max(-1, dot(a, b))));
  if (angle < 0.02) return '';
  // A raised line to a hidden place would end in the air, so it sinks to the ground as either end nears the edge.
  const camera = toVector(view);
  const inside = (Math.min(dot(a, camera), dot(b, camera)) - 1 / cameraDistance(frame)) / 0.25;
  const peak = Math.min(0.32, angle * 0.16) * Math.min(1, Math.max(0, inside));
  let path = '';
  let pen = false;
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const wa = Math.sin((1 - t) * angle) / Math.sin(angle);
    const wb = Math.sin(t * angle) / Math.sin(angle);
    const p: Vec3 = [a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb];
    const s = project(p, Math.sin(t * Math.PI) * peak, view, frame);
    if (s.visible) path += `${pen ? 'L' : 'M'}${s.x.toFixed(1)} ${s.y.toFixed(1)}`;
    pen = s.visible;
  }
  return path;
}

/** Where the Sun is overhead now. shortcut: ignores the equation of time (up to 4 degrees), enough for lighting. */
export function sunPosition(now: Date): LatLon {
  const start = Date.UTC(now.getUTCFullYear(), 0, 1);
  const day = (now.getTime() - start) / 86_400_000;
  const hours = now.getUTCHours() + now.getUTCMinutes() / 60;
  return { lat: -23.44 * Math.cos(((2 * Math.PI) / 365.25) * (day + 10)), lon: (12 - hours) * 15 };
}

/** Moves from one view to another the short way round. */
export function blendView(from: LatLon, to: LatLon, t: number): LatLon {
  const turn = ((((to.lon - from.lon + 180) % 360) + 360) % 360) - 180;
  return { lat: from.lat + (to.lat - from.lat) * t, lon: from.lon + turn * t };
}

/**
 * A satellite on a tilted ring around the planet, held still against the screen so the ground spins under it.
 * `orbit` is in planet radii; hidden only while it is behind the planet.
 */
export function orbitPoint(
  theta: number,
  orbit: number,
  incline: number,
  roll: number,
  frame: Pick<GlobeFrame, 'cx' | 'cy' | 'radius'>,
): ScreenPoint {
  const x = orbit * Math.cos(theta);
  const y = orbit * Math.sin(theta) * Math.sin(incline);
  const z = orbit * Math.sin(theta) * Math.cos(incline);
  const X = x * Math.cos(roll) - y * Math.sin(roll);
  const Y = x * Math.sin(roll) + y * Math.cos(roll);
  return { x: frame.cx + X * frame.radius, y: frame.cy - Y * frame.radius, visible: z >= 0 || Math.hypot(X, Y) >= 1 };
}
