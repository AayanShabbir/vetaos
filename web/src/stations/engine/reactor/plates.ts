import { R } from './geometry';
import { coreText, STAGES, TAU, type Core, type Mark } from './layout';
import type { ReactorStages } from './types';

/** Words for the canvas, drawn once in 2D when they change: the engraved ring text and the number in the well. */

const WIDTH = 4096;
const ROW = 128;
/** Letter height as a part of the outer radius. The scene hides the engraving when this is under 12 px. */
export const PLATE_TEXT = 0.046;
/** The numbers of the scale: normally this high, and on a smaller machine up to the height of their track. */
const SCALE_TEXT = 0.036;
export const SCALE_TEXT_MAX = 0.042;
export const PLATE_FONT = '"Geist Mono", ui-monospace, monospace';

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  const context = element.getContext('2d');
  if (!context) throw new Error('No 2D canvas for the reactor text');
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  return [element, context];
}

export function createRingPlate() {
  const [element, context] = canvas(WIDTH, ROW * 2);
  const write = (
    text: string,
    angle: number,
    row: 0 | 1,
    radius: number,
    band: number,
    size: number,
  ) => {
    // The strip is bent round the ring, so a pixel is not square: scale each way to keep the letters' shape.
    const perX = WIDTH / (TAU * radius);
    const perY = ROW / band;
    const x = (((angle / TAU) % 1) + 1) % 1;
    for (const wrap of [-1, 0, 1]) {
      context.save();
      context.translate((x + wrap) * WIDTH, row === 0 ? ROW * 1.5 : ROW * 0.5);
      if (Math.cos(angle) < -0.01) context.rotate(Math.PI);
      context.scale(perX / perY, 1);
      context.font = `500 ${size * perY}px ${PLATE_FONT}`;
      context.fillText(text, 0, size * perY * 0.04);
      context.restore();
    }
  };
  return {
    element,
    /** `radius` is the machine's outer radius in CSS pixels: the numbers grow a little to stay 12 px. */
    draw(scale: number, stages: ReactorStages | null, radius: number) {
      context.fillStyle = 'black';
      context.fillRect(0, 0, WIDTH, ROW * 2);
      context.fillStyle = 'white';
      const size = Math.min(SCALE_TEXT_MAX, Math.max(SCALE_TEXT, 12.1 / Math.max(1, radius)));
      if (scale > 0) {
        for (let i = 0; i < 10; i += 1)
          write(`${i * 10}`, (i / 10) * scale, 0, R.scaleText, 0.05, size);
      }
      STAGES.forEach(({ key, label }, i) => {
        write(
          `${label} ${stages ? stages[key] : '—'}`,
          (i / STAGES.length) * TAU,
          1,
          R.stageText,
          0.062,
          PLATE_TEXT,
        );
      });
    },
  };
}

function drawMark(context: CanvasRenderingContext2D, mark: Mark, x: number, y: number, r: number) {
  context.beginPath();
  context.lineWidth = r * 0.36;
  if (mark === 'dot' || mark === 'ring') context.arc(x, y, r * 0.8, 0, TAU);
  else if (mark === 'diamond') {
    context.moveTo(x, y - r);
    context.lineTo(x + r, y);
    context.lineTo(x, y + r);
    context.lineTo(x - r, y);
  } else if (mark === 'triangle') {
    context.moveTo(x, y - r);
    context.lineTo(x + r, y + r * 0.8);
    context.lineTo(x - r, y + r * 0.8);
  } else if (mark === 'dash') {
    for (const k of [0, 1, 2, 3]) {
      context.moveTo(
        x + r * 0.8 * Math.cos(k * 1.571 + 0.35),
        y + r * 0.8 * Math.sin(k * 1.571 + 0.35),
      );
      context.arc(x, y, r * 0.8, k * 1.571 + 0.35, k * 1.571 + 1.22);
    }
  } else {
    context.font = `500 ${r * 2.4}px ${PLATE_FONT}`;
    context.fillText('?', x, y);
  }
  if (mark === 'ring' || mark === 'dash') context.stroke();
  else if (mark !== 'question') {
    context.closePath();
    context.fill();
  }
}

/** Red channel: the number. Green channel: the mark and the word. The shader gives each its colour. */
export function createFacePlate() {
  const [element, context] = canvas(1024, 768);
  return {
    element,
    /** `radius` is the machine's outer radius in CSS pixels: on a small machine the word grows to stay 12 px. */
    draw({ count, word, mark }: Core, radius: number) {
      context.globalCompositeOperation = 'source-over';
      context.fillStyle = 'black';
      context.fillRect(0, 0, 1024, 768);
      context.globalCompositeOperation = 'lighter';
      context.fillStyle = context.strokeStyle = 'rgb(255 0 0)';
      const { letter, text } = coreText(word, radius);
      const grown = text === 'mark' ? 60 : letter - 104;
      const size = (count.length > 3 ? 250 : count.length > 2 ? 320 : 410) - grown * 0.8;
      context.font = `400 ${size}px ${PLATE_FONT}`;
      context.fillText(count, 512, 318 - grown * 0.3);
      context.fillStyle = context.strokeStyle = 'rgb(0 255 0)';
      if (text === 'mark') {
        drawMark(context, mark, 512, 596, 84);
        return;
      }
      context.font = `500 ${letter}px ${PLATE_FONT}`;
      const width = context.measureText(word).width;
      const shift = text === 'both' ? letter * 0.48 : 0;
      context.fillText(word, 512 + shift, 604);
      if (shift)
        drawMark(context, mark, 512 + shift - width / 2 - letter * 0.6, 602, letter * 0.33);
    },
  };
}
