// @vitest-environment node
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeBody, NONE_REGION, RELIEF_CHARTS, type BodyHead } from '../bodyAsset';
import { REGION_IDS } from '../bodyTypes';

const folder = path.resolve(import.meta.dirname, '../../../public/assets/body');
const read = (name: string) => fs.readFileSync(path.join(folder, name));
const head = JSON.parse(read('body.json').toString()) as BodyHead;
const blobs = head.levels.map(({ file }) => new Uint8Array(read(file)).buffer as ArrayBuffer);
const whole = decodeBody(head, blobs);
const skin = whole.levels[2]!.skin;

/** Weight of one region at one vertex, 0..255. */
const share = (vertex: number, region: number) =>
  [0, 1, 2, 3].reduce((sum, k) => sum + (skin.region[vertex * 4 + k] === region ? skin.weight[vertex * 4 + k]! : 0), 0);

describe('body asset', () => {
  it('is at most 3 MB, in three levels, with a CC0 licence beside it', () => {
    const bytes = fs.readdirSync(folder).reduce((sum, name) => sum + fs.statSync(path.join(folder, name)).size, 0);
    expect(bytes).toBeLessThanOrEqual(3 * 1024 * 1024);
    expect(head.levels.map((level) => level.file)).toEqual(['body-low.bin', 'body-mid.bin', 'body-high.bin']);
    expect(read('LICENSE').toString()).toContain('CC0 1.0 Universal');
  });

  it('names the regions in the order the app uses', () => {
    expect(head.regions).toEqual([...REGION_IDS, 'none']);
    expect(Object.keys(head.anchors)).toEqual([...REGION_IDS]);
  });

  it('has points of every region on both sides', () => {
    REGION_IDS.forEach((id, region) => {
      let [left, right] = [0, 0];
      for (let v = 0; v < skin.count; v += 1) {
        if (share(v, region) < 128) continue;
        if (skin.place[v * 4]! > 0) left += 1;
        else if (skin.place[v * 4]! < 0) right += 1;
      }
      expect(left, id).toBeGreaterThan(40);
      expect(right, id).toBe(left);
    });
  });

  it('gives every point a region or an explicit none, and none only on head, hands and feet', () => {
    for (let v = 0; v < skin.count; v += 1) {
      const total = [0, 1, 2, 3].reduce((sum, k) => sum + skin.weight[v * 4 + k]!, 0);
      if (total !== 255) expect.fail(`vertex ${v} has weights that add up to ${total}`);
      if (share(v, NONE_REGION) < 128) continue;
      const [x, y] = [0, 1].map((k) => (skin.place[v * 4 + k]! / 32767) * head.reach) as [number, number];
      const bare = y > 6 || y < -6.7 || (Math.abs(x) > 1.95 && y < 1.2);
      if (!bare) expect.fail(`vertex ${v} at ${x}, ${y} has no region`);
    }
  });

  it('only points at vertices the level has, on every level', () => {
    head.levels.forEach((_, n) => {
      const part = decodeBody(head, blobs.slice(0, n + 1)).levels[n]!;
      expect(part.index.length % 3).toBe(0);
      expect(part.index.reduce((most, i) => Math.max(most, i), 0)).toBeLessThan(part.skin.count);
    });
  });

  it('faces outward on both sides', () => {
    // Volume by the divergence theorem: a mirrored half with the wrong winding would cancel the other one.
    const { index } = whole.levels[2]!;
    const volume = (from: number, to: number) => {
      let sum = 0;
      for (let i = from; i < to; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) =>
          [0, 1, 2].map((axis) => skin.place[index[i + k]! * 4 + axis]! / 32767),
        ) as number[][];
        sum +=
          a![0]! * (b![1]! * c![2]! - b![2]! * c![1]!) +
          a![1]! * (b![2]! * c![0]! - b![0]! * c![2]!) +
          a![2]! * (b![0]! * c![1]! - b![1]! * c![0]!);
      }
      return (sum / 6) * head.reach ** 3; // litres, because one unit is 1 dm
    };
    const [left, right] = [volume(0, index.length / 2), volume(index.length / 2, index.length)];
    expect(left).toBeCloseTo(right, 3);
    expect(left + right).toBeGreaterThan(55);
    expect(left + right).toBeLessThan(110);
  });

  it('blends neighbours over 3 to 5.5 cm, with no hard border at knee and shoulder', () => {
    const half = skin.count / 2;
    const dm = (v: number, k: number) => (skin.place[v * 4 + k]! / 32767) * head.reach;
    for (const [one, other] of [
      ['quads', 'tibialis'],
      ['hamstrings', 'calves'],
      ['delt_front', 'chest_upper'],
      ['delt_front', 'biceps'],
      ['delt_side', 'biceps'],
      ['delt_side', 'triceps'],
      ['delt_rear', 'triceps'],
      ['biceps', 'forearms'],
    ] as const) {
      const [a, b] = [REGION_IDS.indexOf(one), REGION_IDS.indexOf(other)];
      const early: number[] = [];
      const late: number[] = [];
      for (let v = 0; v < half; v += 1) {
        const [p, q] = [share(v, a), share(v, b)];
        if (p + q < 204) continue; // only where the two make up nearly all of it
        const t = q / (p + q);
        if (Math.abs(t - 0.1) < 0.05) early.push(v);
        else if (Math.abs(t - 0.9) < 0.05) late.push(v);
      }
      // The way from 10 % to 90 %, for the middle one of all the points on the border.
      const ways = early
        .map((v) => Math.min(...late.map((w) => Math.hypot(...[0, 1, 2].map((k) => dm(v, k) - dm(w, k))))) * 10)
        .sort((x, y) => x - y);
      const middle = ways[ways.length >> 1]!;
      expect(middle, `${one} to ${other}`).toBeGreaterThan(3);
      expect(middle, `${one} to ${other}`).toBeLessThan(5.5);
    }
  });

  it('has a relief picture of the size the page expects, and marks the arm for its own views', () => {
    const { file, width, height, charts } = head.relief;
    const webp = read(file);
    expect(webp.toString('latin1', 8, 16)).toBe('WEBPVP8L');
    const bits = webp.readUInt32LE(21);
    expect([(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1]).toEqual([width, height]);
    expect(Object.keys(charts)).toEqual([...RELIEF_CHARTS]);
    const isArm = (v: number) => (skin.look[v * 4]! & 16) !== 0;
    for (let v = 0; v < skin.count; v += 1) {
      if (share(v, REGION_IDS.indexOf('forearms')) > 200) expect(isArm(v)).toBe(true);
      if (share(v, REGION_IDS.indexOf('quads')) > 200) expect(isArm(v)).toBe(false);
    }
  });

  it('refuses a cut file', () => {
    expect(() => decodeBody(head, [blobs[0]!.slice(0, 100)])).toThrow('wrong size');
  });
});
