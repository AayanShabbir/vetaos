/* Reads veta.bin. The file is made by scripts/assets/veta/build.py; its README holds the format. */

export const BITS_URL = '/assets/veta/veta.bin';

export const KIND = { skin: 0, lip: 1, brow: 2, lash: 3, teeth: 4, collar: 5, cloth: 6, scalp: 7, lid: 8, lowlash: 9 } as const;

export interface Eye {
  x: number;
  y: number;
  z: number;
  r: number;
}

/** `full` is for a page, `dock` for a small panel: fewer and larger grains, made for that size, not thinned out. */
export type Level = 'full' | 'dock';

export interface BitSet {
  count: number;
  position: Float32Array;
  /** xyz normal, w spare. */
  normal: Int8Array;
  /** size step, kind, open sky, key light. */
  data: Uint8Array;
  morphs: Float32Array[];
}

export interface VetaBits {
  /** The solid under the bits: her head as a plain mesh. */
  solid: {
    count: number;
    position: Float32Array;
    normal: Float32Array;
    /** Baked for the neutral face, 0..255: open sky, key light, how coarse the grains are here, 255 on the collar. */
    light: Uint8Array;
    index: Uint32Array;
    morphs: Float32Array[];
  };
  sizeStep: number;
  /** Spreads one set of bits over the solid. Costs some milliseconds; the scene keeps only what it draws. */
  set: (level: Level) => BitSet;
  guides: { count: number; points: number; position: Float32Array; kind: Uint8Array };
  eyes: Eye[];
}

interface Head {
  version: number;
  verts: number;
  quads: number;
  sets: Record<Level, number>;
  guides: number;
  guidePoints: number;
  lo: [number, number, number];
  step: [number, number, number];
  sizeStep: number;
  /** Quads below the first number are skin, quads from the second on are the collar. */
  solidQuads: [number, number];
  shapes: [string, number][];
  eyes: [number, number, number, number][];
  planes: [string, number][];
}

async function inflate(packed: ArrayBuffer): Promise<ArrayBuffer> {
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Response(stream).arrayBuffer();
}

/** Undoes the difference coding: low bytes, then high bytes, each value relative to the one before. */
function undelta(bytes: Uint8Array, count: number): Uint16Array {
  const out = new Uint16Array(count);
  let last = 0;
  for (let i = 0; i < count; i += 1) {
    last = (last + bytes[i]! + (bytes[i + count]! << 8)) & 0xffff;
    out[i] = last;
  }
  return out;
}

/** A small, repeatable random source, so the same bits are dropped and moved in every session. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function decodeBits(raw: ArrayBuffer): VetaBits {
  const view = new DataView(raw);
  if (raw.byteLength < 8 || view.getUint32(0) !== 0x56455441) throw new Error('veta.bin: not a Veta file');
  const textSize = view.getUint32(4, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 8, textSize))) as Head;
  if (head.version !== 2) throw new Error(`veta.bin: version ${head.version} is not known`);
  const planes = new Map<string, Uint8Array>();
  let at = 8 + textSize;
  for (const [name, size] of head.planes) {
    planes.set(name, new Uint8Array(raw, at, size));
    at += size;
  }
  const plane = (name: string) => {
    const bytes = planes.get(name);
    if (!bytes) throw new Error(`veta.bin: ${name} is missing`);
    return bytes;
  };
  const { verts, quads } = head;

  const points = (bytes: Uint8Array, count: number) => {
    const out = new Float32Array(count * 3);
    for (let c = 0; c < 3; c += 1) {
      const q = undelta(bytes.subarray(c * count * 2), count);
      for (let i = 0; i < count; i += 1) out[i * 3 + c] = head.lo[c]! + q[i]! * head.step[c]!;
    }
    return out;
  };

  const position = points(plane('verts'), verts);
  const corner = [0, 1, 2, 3].map((c) => undelta(plane('quads').subarray(c * quads * 2), quads));
  const tris = new Uint32Array(quads * 6);
  for (let q = 0; q < quads; q += 1) {
    const [a, b, c, d] = corner.map((column) => column[q]!) as [number, number, number, number];
    tris.set([a, b, c, a, c, d], q * 6);
  }
  const normal = smoothNormals(position, tris);
  const light = new Uint8Array(verts * 4);
  for (let c = 0; c < 3; c += 1) {
    let last = 0;
    for (let i = 0; i < verts; i += 1) {
      last = (last + plane('light')[c * verts + i]!) & 255;
      light[i * 4 + c] = last;
    }
  }
  const morphs = head.shapes.map(([name, scale]) => {
    const bytes = plane(name);
    const signed = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
    const out = new Float32Array(verts * 3);
    for (let c = 0; c < 3; c += 1) for (let i = 0; i < verts; i += 1) out[i * 3 + c] = signed[c * verts + i]! * scale;
    return out;
  });

  // Skin and collar are drawn as a solid; lashes and teeth exist only as bits.
  const [skinQuads, collarFrom] = head.solidQuads;
  const index = new Uint32Array((skinQuads + quads - collarFrom) * 6);
  index.set(tris.subarray(0, skinQuads * 6));
  index.set(tris.subarray(collarFrom * 6), skinQuads * 6);

  // The collar is the last part of the mesh. It is marked, because it does not turn with the head.
  for (let i = Math.min(...corner[0]!.subarray(collarFrom)); i < verts; i += 1) light[i * 4 + 3] = 255;

  const guideBytes = plane('guides');
  const guideCount = head.guides * head.guidePoints;
  return {
    solid: { count: verts, position, normal, light, index, morphs },
    sizeStep: head.sizeStep,
    set: (level) => spread(head.sets[level], (name) => plane(`${level}.${name}`), position, normal, light, tris, morphs),
    guides: {
      count: head.guides,
      points: head.guidePoints,
      position: points(guideBytes, guideCount),
      kind: guideBytes.slice(guideCount * 6),
    },
    eyes: head.eyes.map(([x, y, z, r]) => ({ x, y, z, r })),
  };
}

function smoothNormals(p: Float32Array, tris: Uint32Array): Float32Array {
  const n = new Float32Array(p.length);
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [tris[t]! * 3, tris[t + 1]! * 3, tris[t + 2]! * 3];
    const [ux, uy, uz] = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
    const [vx, vy, vz] = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
    const [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const i of [a, b, c]) {
      n[i]! += x;
      n[i + 1]! += y;
      n[i + 2]! += z;
    }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
    n[i]! /= l;
    n[i + 1]! /= l;
    n[i + 2]! /= l;
  }
  return n;
}

/** Puts every bit on its triangle. */
function spread(
  count: number,
  plane: (name: string) => Uint8Array,
  position: Float32Array,
  normal: Float32Array,
  light: Uint8Array,
  tris: Uint32Array,
  morphs: Float32Array[],
): BitSet {
  const tri = undelta(plane('tri'), count);
  const uv = plane('uv');
  const kind = plane('kind');
  const size = plane('size');
  const out = {
    count,
    position: new Float32Array(count * 3),
    normal: new Int8Array(count * 4),
    data: new Uint8Array(count * 4),
    morphs: morphs.map(() => new Float32Array(count * 3)),
  };
  for (let i = 0; i < count; i += 1) {
    const [a, b, c] = [tris[tri[i]! * 3]!, tris[tri[i]! * 3 + 1]!, tris[tri[i]! * 3 + 2]!];
    const u = uv[i]! / 255;
    const v = uv[i + count]! / 255;
    const w = 1 - u - v;
    for (let k = 0; k < 3; k += 1) {
      const mix = (source: Float32Array) => source[a * 3 + k]! * w + source[b * 3 + k]! * u + source[c * 3 + k]! * v;
      out.position[i * 3 + k] = mix(position);
      out.normal[i * 4 + k] = Math.round(mix(normal) * 127);
      morphs.forEach((morph, m) => (out.morphs[m]![i * 3 + k] = mix(morph)));
    }
    out.data[i * 4] = size[i]!;
    out.data[i * 4 + 1] = kind[i]!;
    for (let k = 0; k < 2; k += 1) {
      out.data[i * 4 + 2 + k] = Math.round(light[a * 4 + k]! * w + light[b * 4 + k]! * u + light[c * 4 + k]! * v);
    }
  }
  return out;
}

export async function loadBits(url: string = BITS_URL, signal?: AbortSignal): Promise<VetaBits> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`veta.bin: HTTP ${response.status}`);
  return decodeBits(await inflate(await response.arrayBuffer()));
}
