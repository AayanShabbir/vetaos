const clamp = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));

/** What stands under the line of `main`: the tag, the dates and the readout. */
const UNDER = 60;
const HEADS = 28;
const LEAST = 48;
const TALLEST = 208;
const SLOT = 56;

export interface MergeLineLayout {
  /** The newest commit on `main`: left of it is history, right of it is what still has to pass. */
  now: number;
  /** Where the lanes come back to `main`. */
  bus: number;
  trunk: number;
  lanes: number;
  laneHeight: number;
  laneTop: (index: number) => number;
  laneLine: (index: number) => number;
  slot: (index: number, count: number) => number;
  /** From the left edge of the first slot to the bus. */
  gates: number;
  /** How many columns there is room for, without review, conflicts and merge. */
  checks: number;
  step: number;
  commits: number;
  commitX: (behind: number) => number;
  /** Where a lane leaves `main`. A lane that is very far behind starts at the edge of the zone. */
  branchX: (behind: number) => number;
}

/** Where everything stands. Pure, so that it can be checked without a browser. */
export function mergeLineLayout(
  width: number,
  height: number,
  pulls: number,
  commits: number,
  /** How far behind the furthest lane is, so that the lanes do not all start at the edge. */
  furthest = 0,
): MergeLineLayout {
  const now = clamp(224, Math.round(width * 0.29), 384);
  const bus = width - 16;
  const first = now + 24;
  const last = bus - 16;
  const trunk = height - UNDER;
  const room = trunk - 16 - HEADS;
  // One line is kept free for "more" when not all fit.
  const fit = Math.max(1, Math.floor(room / LEAST));
  const lanes = pulls <= fit ? pulls : Math.max(1, Math.floor((room - 32) / LEAST));
  const space = pulls <= fit ? room : room - 32;
  const laneHeight = Math.floor(Math.min(TALLEST, space / Math.max(1, lanes)));
  const past = now - 40;
  const edge = Math.round(now * 0.55);
  const reach = furthest ? Math.floor((now - edge) / furthest) : 24;
  const step = clamp(9, Math.min(reach, Math.floor(past / (commits + 1))), 24);
  const laneTop = (index: number) => HEADS + index * laneHeight;
  return {
    now,
    bus,
    trunk,
    lanes,
    laneHeight,
    laneTop,
    laneLine: (index) => laneTop(index) + Math.round((laneHeight - 40) / 2) + 32,
    slot: (index, count) => Math.round(first + ((index + 0.5) * (last - first)) / count),
    gates: last - first,
    checks: Math.max(2, Math.floor((last - first) / SLOT) - 3),
    step,
    commits: Math.min(commits, Math.floor(past / step)),
    commitX: (behind) => now - behind * step,
    branchX: (behind) => Math.max(edge, now - behind * step),
  };
}
