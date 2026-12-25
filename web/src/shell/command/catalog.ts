import { HARNESS_SPECS } from '../../data/harnesses';
import { actionArgs } from './actionInfo';
import type { SourceState, Shelf, Thing, Tone } from './data';
import { match } from './fuzzy';
import { ACTION_KEYS } from './keys';
import { motionPlan, openPlan, pressPlan, type Plan, type PlanContext } from './plan';
import { SCREENS } from './screens';

export interface Entry {
  id: string;
  label: string;
  /** Second column. */
  detail?: string;
  tone?: Tone;
  word?: string;
  key?: string;
  /** The line that does the same, shown when no key does. */
  command?: string;
  /** More words that find it. */
  find?: string;
  plan: Plan;
  /** Letters of the label that matched. */
  at?: readonly number[];
}

export interface Group {
  title: string;
  source?: SourceState;
  readAt?: string | null;
  note?: string | null;
  entries: Entry[];
  /** Matches that are not shown. */
  more: number;
}

export const thingEntry = (thing: Thing): Entry => ({
  id: `${thing.kind}-${thing.id}`,
  label: thing.title,
  detail: [thing.id, thing.tool ?? (thing.kind === 'run' ? 'tool not known' : null)].filter(Boolean).join(' · '),
  tone: thing.tone,
  word: thing.word,
  find: `${thing.id} ${thing.kind} ${thing.tool ?? ''} ${thing.word}`,
  plan: openPlan(thing),
});

const shelfGroup = (title: string, shelf: Shelf): Group => ({
  title,
  source: shelf.source,
  readAt: shelf.readAt,
  note: shelf.note,
  entries: shelf.things.map(thingEntry),
  more: 0,
});

/** Actions that Screens already lists one by one. */
const SCREEN_ACTIONS: ReadonlySet<string> = new Set(['engine.openTab', 'station.open']);
const SETTING_ACTIONS: ReadonlySet<string> = new Set(['theme.toggle', 'motion.set', 'sound.mute']);

function actionEntries(context: PlanContext): Entry[] {
  return context.actions
    .filter((name) => !SCREEN_ACTIONS.has(name) && !SETTING_ACTIONS.has(name))
    .flatMap((name) => {
      const args = actionArgs(name);
      return (args.length ? args.map((item) => item.arg) : ['']).map((arg): Entry => {
        const { label } = context.readAction(name, arg);
        const line = arg ? `${name} ${arg}` : name;
        return {
          id: `action-${line}`,
          label: label ?? name,
          key: arg ? undefined : ACTION_KEYS[name],
          command: line,
          find: line,
          plan: pressPlan(name, arg, context),
        };
      });
    });
}

function settingEntries(context: PlanContext): Entry[] {
  const pages = SCREENS.filter((screen) => screen.settings).map(
    (screen): Entry => ({
      id: `go-${screen.name}`,
      label: screen.label,
      command: `go ${screen.name}`,
      plan: { say: `Goes to ${screen.label}.`, effect: { do: 'go', screen } },
    }),
  );
  const motion = (['full', 'calm', 'still'] as const).map(
    (level): Entry => ({
      id: `motion-${level}`,
      label: `Motion: ${level}`,
      command: `motion ${level}`,
      find: 'reduce motion animation',
      plan: motionPlan(level, context),
    }),
  );
  const pressed = context.actions
    .filter((name) => name === 'theme.toggle' || name === 'sound.mute')
    .map(
      (name): Entry => ({
        id: `action-${name}`,
        label: context.readAction(name, '').label ?? name,
        command: name,
        find: 'dark light theme mute sound',
        plan: pressPlan(name, '', context),
      }),
    );
  return [...pressed, ...motion, ...pages];
}

export function catalog(context: PlanContext): Group[] {
  const { data } = context;
  const plain = (title: string, entries: Entry[]): Group => ({ title, entries, more: 0 });
  return [
    plain(
      'Screens',
      SCREENS.filter((screen) => !screen.settings).map((screen) => ({
        id: `go-${screen.name}`,
        label: screen.label,
        key: screen.key,
        command: `go ${screen.name}`,
        find: screen.alias,
        plan: { say: `Goes to ${screen.label}.`, effect: { do: 'go', screen } },
      })),
    ),
    shelfGroup('Runs', data.runs),
    shelfGroup('Requests', data.requests),
    shelfGroup('Tasks', data.tasks),
    plain(
      'Tools',
      HARNESS_SPECS.map((tool) => ({
        id: `tool-${tool.id}`,
        label: tool.name,
        detail: 'on Fleet',
        find: tool.id,
        plan: { say: `Shows ${tool.name} on Fleet.`, effect: { do: 'tool', id: tool.id } },
      })),
    ),
    plain('Settings', settingEntries(context)),
    plain('Actions', actionEntries(context)),
  ];
}

const FOUND_LIMIT = 8;
const START_LIMIT = 5;

/** Groups with their best match first, and the group with the best match on top. */
export function search(query: string, groups: readonly Group[], needs: Shelf): Group[] {
  if (!query.trim()) {
    const waiting = shelfGroup('Needs you', needs);
    // The same request is also under Requests, so its row here needs a name of its own.
    waiting.entries = waiting.entries.map((entry) => ({ ...entry, id: `needs-${entry.id}` }));
    const start = [waiting, ...groups];
    return start
      .map((group) => {
        const limit = group.title === 'Screens' ? 14 : START_LIMIT;
        return { ...group, entries: group.entries.slice(0, limit), more: Math.max(0, group.entries.length - limit) };
      })
      .filter((group) => group.entries.length > 0 || group.source === 'unknown');
  }
  return groups
    .map((group) => {
      const found = group.entries
        .flatMap((entry) => {
          const label = match(query, entry.label);
          const other = match(query, `${entry.label} ${group.title} ${entry.find ?? ''}`);
          if (!label && !other) return [];
          return [{ entry: { ...entry, at: label?.at }, score: Math.max(label?.score ?? -Infinity, (other?.score ?? -Infinity) * 0.7) }];
        })
        .sort((a, b) => b.score - a.score);
      return {
        best: found[0]?.score ?? -Infinity,
        group: {
          ...group,
          entries: found.slice(0, FOUND_LIMIT).map((item) => item.entry),
          more: Math.max(0, found.length - FOUND_LIMIT),
        },
      };
    })
    .filter(({ group }) => group.entries.length > 0)
    .sort((a, b) => b.best - a.best)
    .map(({ group }) => group);
}
