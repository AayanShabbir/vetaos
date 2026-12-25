import { afterEach, describe, expect, it, vi } from 'vitest';
import { findFreePlace, takenBoxes, type Box } from './quietPlace';

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });
const line = { width: 320, height: 32 };

describe('findFreePlace', () => {
  it('stands at the top in the middle when nothing is there', () => {
    expect(findFreePlace(line, 1440, [])).toEqual({ left: 560, top: 8 });
  });

  it('moves beside a control in the middle of the heading row', () => {
    const row = [box(20, 12, 130, 20), box(556, 12, 154, 24), box(1264, 12, 160, 24)];
    const place = findFreePlace(line, 1440, row)!;
    expect(place.top).toBe(8);
    for (const taken of row) expect(place.left >= taken.right + 8 || place.left + 320 <= taken.left - 8).toBe(true);
  });

  it('goes under a full row, and gives up when the whole strip is full', () => {
    expect(findFreePlace(line, 1440, [box(0, 8, 1440, 32)])).toEqual({ left: 560, top: 40 });
    expect(findFreePlace(line, 1440, [box(0, 0, 1440, 400)])).toBeNull();
    expect(findFreePlace(line, 300, [])).toBeNull();
  });
});

describe('takenBoxes', () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('counts words, controls and icons at the top of the page, but not the line itself', () => {
    const at = (top: number) => ({ ...box(0, top, 50, 20), width: 50, height: 20 }) as DOMRect;
    const put = (tag: string, text: string) => {
      const element = document.createElement(tag);
      element.textContent = text;
      document.body.append(element);
      return element;
    };
    put('h1', 'Title');
    put('input', '');
    put('button', 'low');
    put('img', '');
    put('img', '').id = 'drawing';
    const own = put('p', 'hello');
    Range.prototype.getBoundingClientRect = function (this: Range) {
      return at(this.startContainer.nodeValue === 'low' ? 700 : 8);
    };
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const size = this.id === 'drawing' ? 600 : 20;
      return { ...at(this.tagName === 'BUTTON' ? 700 : 8), width: size };
    });
    expect(takenBoxes(own)).toHaveLength(3);
    // jsdom has no range boxes of its own.
    delete (Range.prototype as Partial<Range>).getBoundingClientRect;
  });
});
