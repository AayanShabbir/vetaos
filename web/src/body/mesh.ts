import { regions, type RegionId } from './model';

// Little-endian counts, signed Q8.8 positions, 3 joint IDs and UNORM8
// influences, then four indices per patch. Index 24 deliberately means none.
export function unpack(buffer: ArrayBuffer) {
  const header = new DataView(buffer);
  const vertices = header.getUint32(0, true),
    faces = header.getUint32(4, true);
  if (!vertices || !faces || 8 + vertices * 12 + faces * 8 !== buffer.byteLength)
    throw new Error('Malformed body');
  const xyz = new Int16Array(buffer, 8, vertices * 3);
  const paint = new Uint8Array(buffer, 8 + vertices * 6, vertices * 6);
  const quads = new Uint16Array(buffer, 8 + vertices * 12);
  return { vertices, faces, xyz, paint, quads };
}

export function expand(buffer: ArrayBuffer) {
  const { vertices, faces, xyz, paint, quads } = unpack(buffer);
  const normals = new Float32Array(vertices * 3);
  const indices = new Uint32Array(faces * 6);
  const points = new Float32Array(quads.length * 3);
  const smooth = new Float32Array(points.length);
  const joints = new Uint8Array(points.length);
  const weights = new Uint8Array(points.length);
  const corners = new Uint8Array(quads.length * 2);
  const anchors = regions.map(() => [] as number[]);
  for (let i = 0; i < vertices; i++) {
    if (xyz[i * 3]! >= 0 && paint[i * 6 + 3]! > 150) anchors[paint[i * 6]!]?.push(i);
  }
  for (let f = 0; f < faces; f++) {
    const k = 4 * f;
    const a = quads[k]! * 3,
      b = quads[k + 1]! * 3,
      c = quads[k + 2]! * 3,
      d = quads[k + 3]! * 3;
    // Cross the diagonals for area-weighted normals, never for wire edges.
    const x = xyz[c]! - xyz[a]!,
      y = xyz[c + 1]! - xyz[a + 1]!,
      z = xyz[c + 2]! - xyz[a + 2]!;
    const u = xyz[d]! - xyz[b]!,
      v = xyz[d + 1]! - xyz[b + 1]!,
      w = xyz[d + 2]! - xyz[b + 2]!;
    for (let j = k; j < k + 4; j++) {
      const t = quads[j]! * 3;
      normals[t]! += y * w - z * v;
      normals[t + 1]! += z * u - x * w;
      normals[t + 2]! += x * v - y * u;
    }
    indices.set([k, k + 1, k + 2, k, k + 2, k + 3], f * 6);
    corners.set([0, 0, 1, 0, 1, 1, 0, 1], k * 2);
  }
  for (let i = 0; i < quads.length; i++) {
    const t = quads[i]!;
    for (let j = 0; j < 3; j++) {
      points[3 * i + j] = xyz[3 * t + j]! / 256;
      smooth[3 * i + j] = normals[3 * t + j]!;
      joints[3 * i + j] = paint[6 * t + j]!;
      weights[3 * i + j] = paint[6 * t + 3 + j]!;
    }
  }
  // Keep the actual surface sample closest to each right-half centroid.
  const pins = anchors.map((ids) => {
    const center = [0, 1, 2].map((j) => ids.reduce((s, i) => s + xyz[3 * i + j]!, 0) / ids.length);
    const distance = (i: number) => center.reduce((s, v, j) => s + (xyz[3 * i + j]! - v) ** 2, 0);
    const best = ids.reduce((a, b) => (distance(a) < distance(b) ? a : b));
    return center.map((_, j) => xyz[3 * best + j]! / 256);
  });
  return { points, smooth, indices, joints, weights, corners, pins, xyz, paint, quads };
}

// Project only on click. A frontmost barycentric hit also resolves small,
// overlapping patches (e.g. a hand across a thigh) without GPU readback.
export function pick(
  mesh: ReturnType<typeof expand>,
  project: (x: number, y: number, z: number) => number[],
  x: number,
  y: number,
): RegionId | undefined {
  const { xyz, quads, paint } = mesh;
  const screen = Array.from({ length: xyz.length / 3 }, (_, i) =>
    project(xyz[3 * i]! / 256, xyz[3 * i + 1]! / 256, xyz[3 * i + 2]! / 256),
  );
  let depth = -Infinity,
    winner;
  for (let i = 0; i < quads.length; i += 4) {
    for (let j = 1; j <= 2; j++) {
      const ids = [quads[i]!, quads[i + j]!, quads[i + j + 1]!];
      const a = screen[ids[0]!]!,
        b = screen[ids[1]!]!,
        c = screen[ids[2]!]!;
      const bx = b[0]! - a[0]!,
        by = b[1]! - a[1]!,
        cx = c[0]! - a[0]!,
        cy = c[1]! - a[1]!;
      const det = bx * cy - by * cx;
      if (!det) continue;
      const u = ((x - a[0]!) * cy - (y - a[1]!) * cx) / det,
        v = (bx * (y - a[1]!) - by * (x - a[0]!)) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const z = a[2]! * (1 - u - v) + b[2]! * u + c[2]! * v;
      if (z <= depth) continue;
      depth = z;
      const votes = new Float32Array(25);
      ids.forEach((id, k) => {
        for (let r = 0; r < 3; r++)
          votes[paint[id * 6 + r]!]! += paint[id * 6 + 3 + r]! * [1 - u - v, u, v][k]!;
      });
      winner = regions[votes.indexOf(Math.max(...votes))];
    }
  }
  return winner;
}
