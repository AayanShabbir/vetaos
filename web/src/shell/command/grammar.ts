import { canonicalHarnessName, HARNESS_SPECS } from '../../data/harnesses';
import type { Thing } from './data';
import { match } from './fuzzy';
import { SCREENS } from './screens';

export const RUN_FILTERS = ['failed', 'running', 'waiting'] as const;
export type RunFilter = (typeof RUN_FILTERS)[number];
export const MOTION_LEVELS = ['full', 'calm', 'still'] as const;
export type MotionLevel = (typeof MOTION_LEVELS)[number];

export type Command =
  | { verb: 'go'; screen: string }
  | { verb: 'runs'; filter: RunFilter | null; tool: string | null }
  | { verb: 'open'; target: string }
  | { verb: 'needs' }
  | { verb: 'mute' }
  | { verb: 'motion'; level: MotionLevel }
  | { verb: 'help' }
  | { verb: 'press'; name: string; arg: string };

export type Parsed = { ok: true; command: Command; pipeOpen: boolean } | { ok: false; empty?: true; why: string };

/** The names the line may use besides the fixed words. */
export interface Vocabulary {
  actions: readonly string[];
  /** Tools beyond the roster that the records name. */
  tools: readonly string[];
}

export const VERBS: readonly { verb: Command['verb']; usage: string; about: string }[] = [
  { verb: 'go', usage: 'go <screen>', about: 'Go to a screen' },
  { verb: 'runs', usage: 'runs [failed|running|waiting] [tool]', about: 'List runs' },
  { verb: 'open', usage: 'open <run|task>', about: 'Open a run, a request or a task' },
  { verb: 'needs', usage: 'needs', about: 'List what needs you' },
  { verb: 'motion', usage: 'motion full|calm|still', about: 'Set how much moves' },
  { verb: 'mute', usage: 'mute', about: 'Turn the sound off' },
  { verb: 'help', usage: 'help', about: 'Show the commands and the keys' },
];

const no = (why: string): Parsed => ({ ok: false, why });
const words = (text: string) => text.trim().split(/\s+/).filter(Boolean);
const isOneOf = <T extends string>(list: readonly T[], text: string): text is T => list.includes(text as T);

const toolNames = (vocabulary: Vocabulary) => [
  ...new Set([...HARNESS_SPECS.map((tool) => tool.name), ...vocabulary.tools]),
];

function findTool(text: string, vocabulary: Vocabulary): string | null {
  const name = canonicalHarnessName(text).toLowerCase();
  return toolNames(vocabulary).find((tool) => tool.toLowerCase() === name) ?? null;
}

function nearest(text: string, from: readonly string[]): string {
  const best = from
    .map((name) => ({ name, score: match(text, name)?.score ?? -Infinity }))
    .sort((a, b) => b.score - a.score)[0];
  return best && best.score > -Infinity ? ` Did you mean “${best.name}”?` : '';
}

function parseRuns(rest: string[], vocabulary: Vocabulary): Command | string {
  const first = rest[0]?.toLowerCase() ?? '';
  const filter = isOneOf(RUN_FILTERS, first) ? first : null;
  const toolText = rest.slice(filter ? 1 : 0).join(' ');
  if (!toolText) return { verb: 'runs', filter, tool: null };
  const tool = findTool(toolText, vocabulary);
  if (tool) return { verb: 'runs', filter, tool };
  const known = [...(filter ? [] : RUN_FILTERS), ...toolNames(vocabulary)];
  return `“${toolText}” is not ${filter ? 'a tool' : 'a state or a tool'}.${nearest(toolText, known)}`;
}

function parseCommand(text: string, vocabulary: Vocabulary): Command | string {
  const [head = '', ...rest] = words(text);
  const verb = head.toLowerCase();
  const alone = (command: Command) => (rest.length ? `“${verb}” takes nothing after it.` : command);
  switch (verb) {
    case 'go':
      return rest.length ? { verb, screen: rest.join(' ') } : 'Say which screen, for example “go map”.';
    case 'runs':
      return parseRuns(rest, vocabulary);
    case 'open':
      return { verb, target: rest.join(' ') };
    case 'needs':
    case 'mute':
    case 'help':
      return alone({ verb });
    case 'motion': {
      const level = rest.join(' ').toLowerCase();
      return isOneOf(MOTION_LEVELS, level) ? { verb, level } : 'Say how much moves: full, calm or still.';
    }
  }
  const name =
    vocabulary.actions.find((action) => action === head) ??
    vocabulary.actions.find((action) => action.toLowerCase() === verb);
  if (name) return { verb: 'press', name, arg: rest.join(' ') };
  if (head.includes('.')) return `“${head}” is not on this screen.${nearest(head, vocabulary.actions)}`;
  return `“${head}” is not a command.${nearest(head, VERBS.map((item) => item.verb))}`;
}

/** Reads one line. It only looks the words up; nothing in the line is ever run as code. */
export function parse(line: string, vocabulary: Vocabulary): Parsed {
  const parts = line.replace(/^\s*:/, '').split('|');
  if (parts.length > 2) return no('Only one pipe fits in a line.');
  const [left = '', right] = parts;
  if (!left.trim()) {
    return right === undefined
      ? { ok: false, empty: true, why: 'Type a command, or press Tab to see one.' }
      : no('Put a list before the pipe: “runs” or “needs”.');
  }
  const command = parseCommand(left, vocabulary);
  if (typeof command === 'string') return no(command);
  if (right === undefined) {
    if (command.verb === 'open' && !command.target) return no('Say what to open: the id or some words of a run or a task.');
    return { ok: true, command, pipeOpen: false };
  }
  if (command.verb !== 'runs' && command.verb !== 'needs') return no('Only “runs” and “needs” make a list for the pipe.');
  if (right.trim().toLowerCase() !== 'open') return no('After the pipe only “open” works.');
  return { ok: true, command, pipeOpen: true };
}

export interface Completion {
  /** The whole line after Tab. */
  line: string;
  label: string;
  about: string;
}

export interface CompletionSource extends Vocabulary {
  things: readonly Thing[];
  argsOf: (action: string) => readonly { arg: string; label: string }[];
  aboutAction: (action: string) => string;
}

interface Candidate {
  word: string;
  /** Shown instead of the word. */
  label?: string;
  about: string;
  /** More text that may match, for example a title. */
  find?: string;
  /** More can follow, so a space is added. */
  more?: boolean;
}

function rank(typed: string, head: string, candidates: readonly Candidate[]): Completion[] {
  return candidates
    .map((item, order) => {
      const word = match(typed, item.word)?.score ?? -Infinity;
      const other = item.find ? (match(typed, item.find)?.score ?? -Infinity) : -Infinity;
      return { item, order, score: Math.max(word, other / 2) };
    })
    .filter(({ score }) => score > -Infinity)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ item }) => ({ line: `${head}${item.word}${item.more ? ' ' : ''}`, label: item.label ?? item.word, about: item.about }));
}

/** What Tab can fill in, best first. A line that is already whole completes to nothing. */
export function complete(line: string, source: CompletionSource): Completion[] {
  const start = line.replace(/^\s*:?\s*/, '');
  const pipe = start.indexOf('|');
  const done = (list: Completion[]) => list.filter((item) => item.line.trim() !== start.trim());
  if (pipe >= 0) {
    return done(rank(start.slice(pipe + 1).trim(), `${start.slice(0, pipe).trim()} | `, [{ word: 'open', about: 'Open the first one' }]));
  }
  const space = start.search(/\s/);
  if (space < 0) {
    const needsMore = ['go', 'open', 'motion', 'runs'];
    return done(
      rank(start, '', [
        ...VERBS.map(({ verb, usage, about }) => ({ word: verb, label: usage, about, more: needsMore.includes(verb) })),
        ...source.actions.map((name) => ({
          word: name,
          about: source.aboutAction(name),
          find: source.aboutAction(name),
          more: source.argsOf(name).length > 0,
        })),
      ]),
    );
  }
  const verb = start.slice(0, space);
  const rest = start.slice(space).trimStart();
  switch (verb.toLowerCase()) {
    case 'go':
      return done(
        rank(rest, 'go ', SCREENS.map((screen) => ({ word: screen.name, about: screen.label, find: screen.alias }))),
      );
    case 'runs': {
      const [first = ''] = words(rest);
      const filtered = isOneOf(RUN_FILTERS, first.toLowerCase()) && /\s/.test(rest);
      const typed = filtered ? rest.slice(first.length).trim() : rest;
      const tools = toolNames(source).map((tool) => ({ word: tool.toLowerCase(), about: `Runs of ${tool}` }));
      const list = filtered
        ? tools
        : [
            { word: 'failed', about: 'Runs that failed' },
            { word: 'running', about: 'Runs at work now' },
            { word: 'waiting', about: 'Runs that wait to start' },
            ...tools,
          ];
      return done(rank(typed.trim(), filtered ? `runs ${first} ` : 'runs ', list));
    }
    case 'open':
      return done(
        rank(rest, 'open ', source.things.map((item) => ({ word: item.id, about: item.title, find: item.title }))),
      );
    case 'motion':
      return done(
        rank(rest, 'motion ', [
          { word: 'full', about: 'Everything moves' },
          { word: 'calm', about: 'Less moves' },
          { word: 'still', about: 'Nothing travels; values still update' },
        ]),
      );
  }
  const name = source.actions.find((action) => action.toLowerCase() === verb.toLowerCase());
  if (!name) return [];
  return done(rank(rest, `${name} `, source.argsOf(name).map(({ arg, label }) => ({ word: arg, about: label }))));
}
