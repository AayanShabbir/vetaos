export interface LabelBox {
  /** The point on the ring the label belongs to. */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Puts labels beside a ring: each near its own point, never over the ring, never over each other,
 * and inside the frame. Returns the top left corner of each label.
 */
export function placeLabels(
  boxes: readonly LabelBox[],
  frame: { width: number; height: number },
  radius: number,
  gap = 6,
): { left: number; top: number }[] {
  const cx = frame.width / 2;
  const cy = frame.height / 2;
  const places = boxes.map(() => ({ left: 0, top: 0 }));
  for (const right of [true, false]) {
    const side = boxes
      .map((box, index) => {
        const dx = box.x - cx;
        const dy = box.y - cy;
        const length = Math.hypot(dx, dy) || 1;
        return { box, index, dx: dx / length, y: cy + (dy / length) * (radius + box.height / 2) };
      })
      .filter((item) => item.dx >= 0 === right)
      .sort((a, b) => a.y - b.y);
    // Down, so that nothing overlaps; then up again from the bottom edge.
    let floor = 0;
    for (const item of side) {
      item.y = Math.max(item.y, floor + item.box.height / 2);
      floor = item.y + item.box.height / 2 + gap;
    }
    let ceiling = frame.height;
    for (const item of [...side].reverse()) {
      item.y = Math.min(item.y, ceiling - item.box.height / 2);
      ceiling = item.y - item.box.height / 2 - gap;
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
