import type { ReactorPalette } from './reactorScene';

type Rgb = [number, number, number];

const toLinear = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;

/** `#rgb`, `#rrggbb` or `rgb(…)` as linear light. */
export function parseColor(text: string): Rgb | null {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
    return [0, 2, 4].map((i) => toLinear(Number.parseInt(full.slice(i, i + 2), 16) / 255)) as Rgb;
  }
  const parts = /^rgba?\(([^)]+)\)$/i
    .exec(text.trim())?.[1]
    ?.split(/[\s,/]+/)
    .map(Number);
  return parts && parts.length >= 3 && parts.slice(0, 3).every(Number.isFinite)
    ? (parts.slice(0, 3).map((value) => toLinear(value / 255)) as Rgb)
    : null;
}

/** The light theme's inks are dark. As light they need the same hue at full strength. */
const lit = (color: Rgb): Rgb => {
  const top = Math.max(...color, 1e-4);
  return color.map((value) => value / top) as Rgb;
};

/** Gunmetal: the strong line colour, darker and with most of its blue taken out, so that only light is blue. */
const metal = (color: Rgb): Rgb => {
  const grey = color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722;
  return color.map((value) => (grey + (value - grey) * 0.42) * 0.8) as Rgb;
};

/** The colour the picture stands on: that of the panel around it, so the canvas has no visible edge. */
function groundOf(element: Element): Rgb | null {
  for (let at: Element | null = element; at; at = at.parentElement) {
    const text = getComputedStyle(at).backgroundColor;
    if (text && text !== 'transparent' && !/[,/]\s*0\)$/.test(text)) return parseColor(text);
  }
  return null;
}

/** The machine's colours, all from web/src/tokens. */
export function readPalette(element: Element): ReactorPalette {
  const style = getComputedStyle(element);
  const read = (name: string): Rgb => parseColor(style.getPropertyValue(name)) ?? [0.5, 0.5, 0.5];
  const ground = groundOf(element) ?? read('--bg-void');
  const light = Math.max(...ground) > 0.4;
  const lamp = (name: string) => (light ? lit(read(name)) : read(name));
  return {
    ground,
    hot: light ? read('--text-inverse') : read('--apple-blue'),
    ice: lamp('--hv-accent'),
    amber: lamp('--hv-status-attention'),
    red: lamp('--hv-status-offline'),
    steel: light ? read('--border-hairline') : read('--hv-status-working'),
    gun: metal(light ? read('--text-tertiary') : read('--border-hairline-strong')),
    ink: read('--hv-text-tertiary'),
  };
}
