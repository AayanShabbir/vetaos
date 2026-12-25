import type { ActionInfo } from './actionInfo';
import type { CommandData, Shelf, Thing } from './data';
import { match } from './fuzzy';
import type { Command, MotionLevel, Parsed, RunFilter } from './grammar';
import { readMotionLevel } from '../../motion';
import { findScreen, type Screen } from './screens';

/** What Enter does. A description only, so it can be shown and tested before anything happens. */
export type Effect =
  | { do: 'go'; screen: Screen }
  | { do: 'open'; thing: Thing }
  | { do: 'tool'; id: string }
  | { do: 'press'; name: string; arg: string }
  | { do: 'motion'; level: MotionLevel }
  | { do: 'keys' }
  | { do: 'list' };

export interface Plan {
  /** One line: what Enter will do, or why it cannot. */
  say: string;
  /** Null when Enter can do nothing. */
  effect: Effect | null;
  /** It may change something outside this window, so it takes a second Enter. */
  outside?: boolean;
  list?: Shelf & { title: string };
}

export interface PlanContext {
  data: CommandData;
  actions: readonly string[];
  readAction: (name: string, arg: string) => ActionInfo;
  /** `system` is true when the computer itself asks for less motion. */
  motion: { reduced: boolean; calm?: boolean; system: boolean };
}

const cannot = (say: string, list?: Plan['list']): Plan => ({ say, effect: null, list });
const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;
const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);
const short = (text: string) => {
  const letters = Array.from(text);
  return letters.length > 60 ? `${letters.slice(0, 59).join('')}…` : text;
};

const FILTERS: Record<RunFilter, { states: readonly string[]; noun: string }> = {
  failed: { states: ['failed'], noun: 'failed run' },
  running: { states: ['running', 'stopping'], noun: 'running run' },
  waiting: { states: ['queued'], noun: 'run waiting to start' },
};

const plural = (n: number, noun: string) =>
  noun.startsWith('run ') ? `${n} run${n === 1 ? '' : 's'}${noun.slice(3)}` : count(n, noun);

export function pressPlan(name: string, arg: string, context: PlanContext): Plan {
  if (!context.actions.includes(name)) return cannot(`“${name}” is not on this screen.`);
  const info = context.readAction(name, arg);
  if (info.blocked) return cannot(sentence(info.blocked));
  return {
    say: info.label
      ? sentence(info.label)
      : `Runs “${name}”. It has no button here, so this line cannot say more about it.`,
    effect: { do: 'press', name, arg },
    outside: info.outside,
  };
}

/** Opening the workspace sheet twice would forget where the focus has to go back to, so its own button's rule counts. */
export function goPlan(screen: Screen, context: PlanContext): Plan {
  const opener = 'map.openWorkspace';
  const why = screen.place.kind === 'workspace' && context.actions.includes(opener) ? context.readAction(opener, '').blocked : null;
  return why ? cannot(sentence(why)) : { say: `Goes to ${screen.label}.`, effect: { do: 'go', screen } };
}

export function openPlan(thing: Thing): Plan {
  const title = `“${short(thing.title)}”`;
  const say =
    thing.kind === 'task'
      ? `Opens the task ${title} on ${thing.screen === 'approval' ? 'Approval' : 'Pipelines'}.`
      : thing.kind === 'request'
        ? `Opens the request ${title} on Approval.`
        : thing.requestId
          ? `Opens the request that holds the run ${thing.id} on Approval.`
          : `Opens the run ${thing.id} on Approval.`;
  return { say, effect: { do: 'open', thing } };
}

export function motionPlan(level: MotionLevel, context: PlanContext): Plan {
  if (context.actions.includes('motion.set')) return pressPlan('motion.set', level, context);
  const { reduced, calm = readMotionLevel() === 'calm', system } = context.motion;
  if (level !== 'still' && system) {
    return cannot('Your computer asks for less motion, so this stays still. Change it in the system settings.');
  }
  if (level === (reduced ? 'still' : calm ? 'calm' : 'full')) return cannot(`Motion is already ${level}.`);
  return {
    say: {
      full: 'Lets everything move.',
      calm: 'Panels fade in together. No glitch.',
      still: 'Stops all travel. Values still update.',
    }[level],
    effect: { do: 'motion', level },
  };
}

function runsList(command: Extract<Command, { verb: 'runs' }>, data: CommandData): { list: Shelf; noun: string; of: string } {
  const { filter, tool } = command;
  const rule = filter ? FILTERS[filter] : null;
  const inState = data.runs.things.filter((run) => !rule || rule.states.includes(run.state));
  const things = tool ? inState.filter((run) => run.tool === tool) : inState;
  const nameless = tool ? inState.filter((run) => run.tool === null).length : 0;
  const note = nameless ? `${count(nameless, 'more run')} did not name a tool.` : null;
  return {
    list: { ...data.runs, things, note: [note, data.runs.note].filter(Boolean).join(' ') || null },
    noun: rule?.noun ?? 'run',
    of: tool ? ` of ${tool}` : '',
  };
}

/** An older request can wait too, so a list that stops early cannot say that nothing does. */
export const nothingNeeds = (needs: Shelf) =>
  needs.more ? 'Nothing here needs you, but older requests were not read.' : 'Nothing needs you.';

function listPlan(list: Shelf, title: string, some: string, none: string, pipeOpen: boolean): Plan {
  const shown = { ...list, title };
  if (list.source === 'unknown') return cannot(`Not known: ${list.note ?? 'nothing was read.'}`, shown);
  const [first] = list.things;
  if (!first) return cannot(list.reading ? 'None yet. The list is still being read.' : none, shown);
  if (pipeOpen) return { ...openPlan(first), say: `First of ${some}. ${openPlan(first).say}`, list: shown };
  return { say: `Goes into the list of ${some}. Arrows choose, Enter opens.`, effect: { do: 'list' }, list: shown };
}

function openByText(target: string, data: CommandData): Plan {
  const all = [...data.requests.things, ...data.runs.things, ...data.tasks.things];
  const wanted = target.toLowerCase();
  const exact = all.find((thing) => thing.id.toLowerCase() === wanted);
  if (exact) return openPlan(exact);
  const found = all
    .map((thing) => ({
      thing,
      score: Math.max(match(target, thing.id)?.score ?? -Infinity, match(target, thing.title)?.score ?? -Infinity),
    }))
    .filter((item) => item.score > -Infinity)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.thing);
  if (found.length === 1) return openPlan(found[0]!);
  if (found.length === 0) {
    const unread = [
      [data.requests, 'requests'],
      [data.runs, 'runs'],
      [data.tasks, 'tasks'],
    ] as const;
    const missing = unread.filter(([shelf]) => shelf.source === 'unknown').map(([, name]) => name);
    return cannot(
      `No run, request or task fits “${target}”.${missing.length ? ` ${sentence(`Not read: ${missing.join(', ')}`)}` : ''}`,
    );
  }
  return cannot(
    `${found.length} fit “${target}”: ${found
      .slice(0, 3)
      .map((thing) => thing.id)
      .join(', ')}${found.length > 3 ? ' and more' : ''}. Type the id.`,
  );
}

export function planOf(parsed: Parsed, context: PlanContext): Plan {
  if (!parsed.ok) return cannot(parsed.why);
  const { command, pipeOpen } = parsed;
  const { data } = context;
  switch (command.verb) {
    case 'go': {
      const screen = findScreen(command.screen);
      return screen
        ? goPlan(screen, context)
        : cannot(`No screen is called “${command.screen}”. Press Tab after “go ” to see them.`);
    }
    case 'runs': {
      const { list, noun, of } = runsList(command, data);
      const some = `${plural(list.things.length, noun)}${of}`;
      const title = `${plural(2, noun).slice(2)}${of}`;
      return listPlan(list, `${title[0]!.toUpperCase()}${title.slice(1)}`, some, `No ${noun}${of} is listed.`, pipeOpen);
    }
    case 'needs': {
      const some = `${count(data.needs.things.length, 'thing')} that need${data.needs.things.length === 1 ? 's' : ''} you`;
      return listPlan(data.needs, 'Needs you', some, nothingNeeds(data.needs), pipeOpen);
    }
    case 'open':
      return openByText(command.target, data);
    case 'mute':
      return context.actions.includes('sound.mute')
        ? pressPlan('sound.mute', '', context)
        : cannot('Nothing here makes a sound yet, so there is nothing to mute.');
    case 'motion':
      return motionPlan(command.level, context);
    case 'help':
      return { say: 'Shows the commands and the keys of this screen.', effect: { do: 'keys' } };
    case 'press':
      return pressPlan(command.name, command.arg, context);
  }
}
