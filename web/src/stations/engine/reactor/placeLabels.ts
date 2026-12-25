export interface LabelBox {
  /** The point on the ring the label belongs to. */
  x: number;
  y: number;
  width: number;
  height: number;
}
interface Frame {
  width: number;
  height: number;
}
interface Place {
  left: number;
  top: number;
}

const GAP = 6;

/** How many labels of this height fit in one column. */
const fits = (height: number, label: number) =>
  Math.max(1, Math.floor((height + GAP) / (label + GAP)));

/** One line for each label when two lines would not fit, even with both sides full. */
export const needsOneLine = (count: number, height: number, twoLines: number) =>
  count > 2 * fits(height, twoLines);

/**
 * Puts labels beside a ring: each near its own point, never over the ring, never over each other,
 * and inside the frame. Returns the top left corner of each label.
 */
export function placeLabels(boxes: readonly LabelBox[], frame: Frame, radius: number): Place[] {
  const cx = frame.width / 2;
  const cy = frame.height / 2;
  const places = boxes.map(() => ({ left: 0, top: 0 }));
  const items = boxes.map((box, index) => {
    const dx = box.x - cx;
    const dy = box.y - cy;
    const length = Math.hypot(dx, dy) || 1;
    return {
      box,
      index,
      dx: dx / length,
      dy: dy / length,
      right: dx >= 0,
      y: cy + (dy / length) * (radius + box.height / 2),
    };
  });

  // Tools without work stand close together. When a side is full, those nearest to the top or the bottom
  // of the ring go over to the other side.
  const room = fits(frame.height, Math.max(0, ...boxes.map((box) => box.height)));
  for (const right of [true, false]) {
    const here = items.filter((item) => item.right === right);
    const free = room - (items.length - here.length);
    here
      .sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx))
      .slice(0, Math.max(0, Math.min(free, here.length - room)))
      .forEach((item) => {
        item.right = !right;
      });
  }

  for (const right of [true, false]) {
    // From the top of the ring down this side. A label from the other side comes before the first or after
    // the last, so that no two lines cross.
    const down = (item: (typeof items)[number]) => {
      const own = item.dx >= 0 === right;
      return own ? -item.dy : Math.sign(-item.dy) * (2 - Math.abs(item.dy));
    };
    const side = items.filter((item) => item.right === right).sort((a, b) => down(b) - down(a));
    // Down, so that nothing overlaps; then up again from the bottom edge.
    let floor = 0;
    for (const item of side) {
      item.y = Math.max(item.y, floor + item.box.height / 2);
      floor = item.y + item.box.height / 2 + GAP;
    }
    let ceiling = frame.height;
    for (const item of [...side].reverse()) {
      item.y = Math.min(item.y, ceiling - item.box.height / 2);
      ceiling = item.y - item.box.height / 2 - GAP;
    }
    for (const { box, index, dx, y } of side) {
      // The edge that faces the ring must clear it over the label's whole height.
      const near = Math.max(0, Math.abs(y - cy) - box.height / 2);
      const clear = near < radius ? Math.sqrt(radius * radius - near * near) : 0;
      const own = Math.abs(dx) * radius - (box.width * (1 - Math.abs(dx))) / 2;
      const edge = Math.max(clear, own, 4);
      const left = right ? cx + edge : cx - edge - box.width;
      places[index] = {
        left: Math.max(0, Math.min(frame.width - box.width, left)),
        top: y - box.height / 2,
      };
    }
  }
  return places;
}

/** Puts small marks on a circle round the ring, each at its own tool, and pushes close ones apart along it. */
export function placeMarks(boxes: readonly LabelBox[], frame: Frame, radius: number): Place[] {
  const cx = frame.width / 2;
  const cy = frame.height / 2;
  const turn = Math.PI * 2;
  const items = boxes
    .map((box, index) => ({ box, index, angle: Math.atan2(box.x - cx, cy - box.y) }))
    .sort((a, b) => a.angle - b.angle);
  const size = Math.max(0, ...boxes.map((box) => Math.hypot(box.width, box.height)));
  const apart = Math.min(
    turn / Math.max(1, items.length),
    2 * Math.asin(Math.min(1, size / 2 / radius)),
  );
  // Each pass shares every overlap between its two marks. Twelve marks settle long before this ends.
  for (let pass = 0; pass < 200 && items.length > 1; pass += 1) {
    let moved = false;
    items.forEach((item, i) => {
      const last = i === items.length - 1;
      const next = items[last ? 0 : i + 1]!;
      const short = apart - (next.angle + (last ? turn : 0) - item.angle);
      if (short < 1e-4) return;
      item.angle -= short / 2;
      next.angle += short / 2;
      moved = true;
    });
    if (!moved) break;
  }
  const places = boxes.map(() => ({ left: 0, top: 0 }));
  for (const { box, index, angle } of items)
    places[index] = {
      left: cx + Math.sin(angle) * radius - box.width / 2,
      top: cy - Math.cos(angle) * radius - box.height / 2,
    };
  return places;
}
