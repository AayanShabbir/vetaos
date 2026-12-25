import { REGION_IDS, type BodyView, type RegionId } from './bodyTypes';

/** Written by scripts/assets/body/build_body.py. Only the left half is stored; the right half is its mirror. */
export interface BodyHead {
  format: number;
  reach: number;
  stride: number;
  ground: number;
  top: number;
  regions: string[];
  levels: { file: string; first: number; vertices: number; indices: number; dots: number; bytes: number }[];
  relief: {
    file: string;
    width: number;
    height: number;
    density: number;
    span: number;
    charts: Record<(typeof RELIEF_CHARTS)[number], [number, number]>;
  };
  anchors: Record<RegionId, { at: [number, number, number]; normal: [number, number, number]; view: BodyView }>;
}

export interface Skin {
  count: number;
  /** xyz and the fibre coordinate, as shares of the int16 range. */
  place: Int16Array;
  normal: Int16Array;
  /** kind, light, depth, cavity */
  look: Uint8Array;
  region: Uint8Array;
  weight: Uint8Array;
}

export interface BodyLevel {
  skin: Skin;
  index: Uint32Array;
}

/** The views in the relief picture, in the order the shader counts them. */
export const RELIEF_CHARTS = ['front', 'back', 'trunk_out', 'leg_in', 'arm_out', 'arm_in'] as const;
export const BODY_ASSETS = '/assets/body/';
export const NONE_REGION = REGION_IDS.length;

const emptySkin = (count: number): Skin => ({
  count,
  place: new Int16Array(count * 4),
  normal: new Int16Array(count * 2),
  look: new Uint8Array(count * 4),
  region: new Uint8Array(count * 4),
  weight: new Uint8Array(count * 4),
});

/** Reads packed vertices into `skin` from `first`, and their mirror pictures from `mirror`. */
function unpack(
  view: DataView,
  offset: number,
  stride: number,
  count: number,
  skin: Skin,
  first: number,
  mirror: number,
) {
  for (let i = 0; i < count; i += 1) {
    const at = offset + i * stride;
    for (const [slot, sign] of [
      [first + i, 1],
      [mirror + i, -1],
    ] as const) {
      const x = view.getInt16(at, true);
      const nx = view.getInt16(at + 8, true);
      skin.place.set(
        [sign * x, view.getInt16(at + 2, true), view.getInt16(at + 4, true), view.getInt16(at + 6, true)],
        slot * 4,
      );
      skin.normal.set([sign * nx, view.getInt16(at + 10, true)], slot * 2);
      for (let k = 0; k < 4; k += 1) {
        skin.look[slot * 4 + k] = view.getUint8(at + 12 + k);
        skin.region[slot * 4 + k] = view.getUint8(at + 16 + k);
        skin.weight[slot * 4 + k] = view.getUint8(at + 20 + k);
      }
    }
  }
}

export interface DecodedBody {
  levels: BodyLevel[];
  dots: Skin | null;
}

/** Turns the first `blobs.length` files into whole bodies. Every level uses the vertices of the ones before it. */
export function decodeBody(head: BodyHead, blobs: readonly ArrayBuffer[]): DecodedBody {
  const used = head.levels.slice(0, blobs.length);
  const last = used.at(-1);
  if (head.format !== 2 || !last) throw new Error('Unknown body file format');
  const half = last.first + last.vertices;
  const skin = emptySkin(half * 2);
  let dots: Skin | null = null;
  const levels = used.map((level, n) => {
    const blob = blobs[n]!;
    if (blob.byteLength !== level.bytes) throw new Error(`${level.file} has the wrong size`);
    const view = new DataView(blob);
    unpack(view, 0, head.stride, level.vertices, skin, level.first, half + level.first);
    let offset = level.vertices * head.stride;
    if (level.dots) {
      dots = emptySkin(level.dots * 2);
      unpack(view, offset, head.stride, level.dots, dots, 0, level.dots);
      offset += level.dots * head.stride;
    }
    const index = new Uint32Array(level.indices * 2);
    for (let i = 0; i < level.indices; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => view.getUint16(offset + (i + k) * 2, true)) as [number, number, number];
      index.set([a, b, c], i);
      // A mirror turns every face inside out, so its corners go the other way round.
      index.set([a + half, c + half, b + half], level.indices + i);
    }
    return { skin, index };
  });
  return { levels, dots };
}

export async function fetchBodyHead(signal: AbortSignal): Promise<BodyHead> {
  const response = await fetch(`${BODY_ASSETS}body.json`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as BodyHead;
}

export async function fetchBodyLevel(file: string, signal: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(BODY_ASSETS + file, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.arrayBuffer();
}
