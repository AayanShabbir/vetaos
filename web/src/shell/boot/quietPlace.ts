/* Where the quiet line can stand without covering a word or a control of the page under it. */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const STEP = 8;
/** The line stays in this strip at the top of the window. */
const STRIP = 160;
const ICON = 32;

/**
 * The free place nearest to the top, then nearest to the middle, with 8 px of air on every side.
 * Null when the strip has none.
 */
export function findFreePlace(
  size: { width: number; height: number },
  windowWidth: number,
  taken: readonly Box[],
): { left: number; top: number } | null {
  const middle = Math.round((windowWidth - size.width) / 2);
  const near = taken.filter((box) => box.top < STRIP + STEP && box.bottom > 0);
  for (let top = STEP; top + size.height <= STRIP; top += STEP) {
    const row = near.filter((box) => box.top < top + size.height && box.bottom > top);
    for (let away = 0; away <= middle - STEP; away += STEP) {
      for (const left of away ? [middle - away, middle + away] : [middle]) {
        const right = left + size.width;
        if (row.every((box) => box.right + STEP <= left || box.left - STEP >= right)) return { left, top };
      }
    }
  }
  return null;
}

/** Boxes of the words, the controls and the icons on the page, without `except`. Words are measured, not their containers. */
export function takenBoxes(except: Element): Box[] {
  const boxes: Box[] = [];
  const add = (box: DOMRect | undefined) => {
    if (box?.width && box.height && box.top < STRIP + STEP) boxes.push(box);
  };
  const range = document.createRange();
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const node = words.currentNode;
    if (!node.nodeValue?.trim() || except.contains(node)) continue;
    range.selectNodeContents(node);
    add(range.getBoundingClientRect?.()); // jsdom has none
  }
  for (const control of document.querySelectorAll('a, button, input, select, textarea, [tabindex="0"]')) {
    if (!except.contains(control)) add(control.getBoundingClientRect());
  }
  // Icons count, large drawings do not.
  for (const icon of document.querySelectorAll('svg, img')) {
    const box = icon.getBoundingClientRect();
    if (box.width <= ICON && !except.contains(icon)) add(box);
  }
  return boxes;
}
