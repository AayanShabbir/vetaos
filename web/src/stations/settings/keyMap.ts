import { screenKeys, SHELL_KEYS, type KeyLine } from '../../shell/command/keys';
import { MOD_KEY } from '../../shell/searchKey';

/*
 * The key map is read from shell/command/keys.ts, the list the key sheet shows. Nothing is written twice here,
 * so a key that is added there shows up on this keyboard, and is checked, by itself.
 */

export type KeyPlace = 'every screen' | 'Engine' | 'stations';
/**
 * clear: only VetaOS uses it. shared: the browser has a use for it too, and VetaOS answers first.
 * layers: the same key in two places, and the top layer takes it. later: kept for something not built.
 * conflict: two uses that cannot both work, or a key that never arrives here.
 */
export type KeyVerdict = 'clear' | 'shared' | 'layers' | 'later' | 'conflict';

export interface KeyBinding {
  id: string;
  /** Needs the Ctrl or Cmd key. */
  mod: boolean;
  /** The key as the browser names it, in lower case. */
  key: string;
  shown: string;
  what: string;
  place: KeyPlace;
  verdict: KeyVerdict;
  /** The other use, when there is one. */
  note: string | null;
}

type Draft = Omit<KeyBinding, 'verdict' | 'note' | 'id'> & { later: boolean };

const ARROWS: Record<string, string> = { '↑': 'arrowup', '↓': 'arrowdown', '←': 'arrowleft', '→': 'arrowright' };
const NAMES: Record<string, string> = { esc: 'escape', space: ' ' };
/** The way back: how a key of the browser is written here. */
const FACES: Record<string, string> = {
  ...Object.fromEntries(Object.entries(ARROWS).map(([face, key]) => [key, face])),
  escape: 'Esc',
  ' ': 'Space',
};

/** "Ctrl+1 to 7" is seven keys, "↑ ↓" is two. */
function readKeys(text: string): { mod: boolean; key: string; shown: string }[] {
  const mod = text.startsWith(`${MOD_KEY}+`);
  const rest = mod ? text.slice(MOD_KEY.length + 1) : text;
  const range = /^(\d) to (\d)$/.exec(rest);
  const parts = range
    ? Array.from({ length: Number(range[2]) - Number(range[1]) + 1 }, (_, i) => String(Number(range[1]) + i))
    : rest.split(' ');
  return parts.map((part) => ({
    mod,
    key: ARROWS[part] ?? NAMES[part.toLowerCase()] ?? part.toLowerCase(),
    shown: mod ? `${MOD_KEY}+${part}` : part,
  }));
}

function drafts(): Draft[] {
  const engine = screenKeys({ domain: 'engine', tab: 'overview', previous: 'life' }).lines;
  const station = screenKeys({ domain: 'settings', tab: 'overview', previous: 'life' }).lines;
  const from = (lines: readonly KeyLine[], place: KeyPlace): Draft[] =>
    lines.flatMap((line) =>
      readKeys(line.keys).map((read) => ({
        ...read,
        place,
        what: line.what.replace(/ · you are here$/, ''),
        later: Boolean(line.later),
      })),
    );
  return [...from(SHELL_KEYS, 'every screen'), ...from(engine, 'Engine'), ...from(station, 'stations')];
}

interface OtherUse {
  who: string;
  what: string;
  /** The key goes to the system and never to a page. */
  taken?: true;
}

/** Uses outside VetaOS, from the help pages of Chrome, Firefox and macOS. */
export function otherUse(mod: boolean, key: string, inBrowser: boolean, mac: boolean): OtherUse | null {
  if (!mod) return null;
  if (mac && key === ' ') return { who: 'macOS', what: 'opens Spotlight', taken: true };
  if (!inBrowser) return null;
  if (/^[1-8]$/.test(key)) return { who: 'the browser', what: 'goes to a tab' };
  if (key === '9') return { who: 'the browser', what: 'goes to the last tab' };
  if (key === 'j') return { who: mac ? 'Firefox' : 'the browser', what: 'opens the downloads' };
  if (key === 'k' && !mac) return { who: 'the browser', what: 'searches the web' };
  if (key === 't' || key === 'n' || key === 'w') return { who: 'the browser', what: 'keeps it for tabs and windows', taken: true };
  return null;
}

const meet = (a: KeyPlace, b: KeyPlace) => a === b || a === 'every screen' || b === 'every screen';

export function buildKeyMap(
  list: readonly Draft[] = drafts(),
  inBrowser = !window.vetaosDesktop,
  mac = MOD_KEY === 'Cmd',
): KeyBinding[] {
  return list.map(({ later, ...line }, index) => {
    const rival = list.find(
      (other, i) => i !== index && other.mod === line.mod && other.key === line.key && meet(other.place, line.place),
    );
    const outside = otherUse(line.mod, line.key, inBrowser, mac);
    const base = { ...line, id: `${line.place} ${line.shown}` };
    // Escape is meant to be used by every layer: the top one takes it.
    if (rival && line.key === 'escape') {
      return { ...base, verdict: 'layers', note: 'The top layer takes it first' };
    }
    if (rival) return { ...base, verdict: 'conflict', note: `Also: ${rival.what}` };
    if (outside?.taken) return { ...base, verdict: 'conflict', note: `${outside.who} ${outside.what} and keeps the key` };
    if (later) return { ...base, verdict: 'later', note: 'Kept free, does nothing yet' };
    if (outside) return { ...base, verdict: 'shared', note: `${outside.who} ${outside.what}` };
    return { ...base, verdict: 'clear', note: null };
  });
}

export interface KeyAnswer {
  /** The key as the browser names it, in lower case, and whether Ctrl or Cmd was held. */
  key: string;
  mod: boolean;
  shown: string;
  /** Empty when nobody uses it. */
  uses: string[];
  verdict: KeyVerdict | 'free';
}

const MODIFIERS = ['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock'];

/** Who answers this key press. Null for a modifier alone. */
export function answerFor(
  event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey'>,
  map: readonly KeyBinding[],
  inBrowser = !window.vetaosDesktop,
  mac = MOD_KEY === 'Cmd',
): KeyAnswer | null {
  if (MODIFIERS.includes(event.key)) return null;
  const mod = event.metaKey || event.ctrlKey;
  const key = event.key.toLowerCase();
  const name = FACES[key] ?? (mod && event.key.length === 1 ? event.key.toUpperCase() : event.key);
  const shown = [mod ? MOD_KEY : null, event.altKey ? 'Alt' : null, name]
    .filter(Boolean)
    .join('+');
  const mine = event.altKey ? [] : map.filter((line) => line.mod === mod && line.key === key);
  const outside = event.altKey ? null : otherUse(mod, key, inBrowser, mac);
  const uses = [
    ...new Set([
      ...mine.map((line) => `${line.what} (${line.place})`),
      ...(outside ? [`${outside.who} ${outside.what}`] : []),
    ]),
  ];
  const worst = (['conflict', 'layers', 'shared', 'later', 'clear'] as const).find((verdict) =>
    mine.some((line) => line.verdict === verdict),
  );
  return { key, mod, shown, uses, verdict: worst ?? (outside ? (outside.taken ? 'conflict' : 'shared') : 'free') };
}

export interface Cap {
  /** The key as the browser names it; `shifted` when Shift is held. */
  key: string;
  shifted?: string;
  face: string;
  /** Width in quarters of a key. */
  size: number;
}

const letters = (row: string): Cap[] => [...row].map((key) => ({ key, face: key.toUpperCase(), size: 4 }));
const plain = (face: string, size: number, key = ''): Cap => ({ key, face, size });
const marks = (pairs: string): Cap[] =>
  pairs.split(' ').map((pair) => ({ key: pair[0]!, shifted: pair[1], face: pair, size: 4 }));

/** A 60 percent board in the US layout: fifteen keys wide, sixty quarters in each row. */
export const KEYBOARD: readonly (readonly Cap[])[] = [
  [plain('Esc', 4, 'escape'), ...[...'1234567890'].map((key) => ({ key, face: key, size: 4 })), ...marks('-_ =+'), plain('Back', 8)],
  [plain('Tab', 6), ...letters('qwertyuiop'), ...marks('[{ ]}'), { key: '\\', shifted: '|', face: '\\|', size: 6 }],
  [plain('Caps', 7), ...letters('asdfghjkl'), ...marks(';: \'"'), plain('Enter', 9)],
  [plain('Shift', 9), ...letters('zxcvbnm'), ...marks(',< .> /?'), plain('Shift', 11)],
  [
    plain(MOD_KEY, 7, 'mod'),
    plain('Alt', 5),
    plain('Space', 27, ' '),
    plain('Alt', 5),
    plain('←', 4, 'arrowleft'),
    plain('↓', 4, 'arrowdown'),
    plain('↑', 4, 'arrowup'),
    plain('→', 4, 'arrowright'),
  ],
];
