export interface Tile<T> {
  item: T;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Areas in proportion to size: halve the list by weight, cut the longer side, repeat. */
export function treemap<T>(items: readonly T[], size: (item: T) => number, x = 0, y = 0, w = 100, h = 100): Tile<T>[] {
  if (items.length <= 1) return items.map((item) => ({ item, x, y, w, h }));
  const total = items.reduce((sum, item) => sum + size(item), 0);
  let cut = 1;
  let first = size(items[0]!);
  while (cut < items.length - 1 && first + size(items[cut]!) / 2 < total / 2) first += size(items[cut++]!);
  const share = total ? first / total : cut / items.length;
  const wide = w >= h;
  return [
    ...treemap(items.slice(0, cut), size, x, y, wide ? w * share : w, wide ? h : h * share),
    ...treemap(
      items.slice(cut),
      size,
      wide ? x + w * share : x,
      wide ? y : y + h * share,
      wide ? w * (1 - share) : w,
      wide ? h : h * (1 - share),
    ),
  ];
}
