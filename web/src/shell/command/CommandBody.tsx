import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import styles from '../CommandPalette.module.css';
import { actionArgs } from './actionInfo';
import { catalog, search, thingEntry, type Entry } from './catalog';
import { complete, parse } from './grammar';
import { readHistory, remember } from './history';
import { onInnerEscape, setMode, type CommandMode } from './mode';
import { openPlan, planOf, type Plan, type PlanContext } from './plan';
import { LIST_ID, Results, rowId, type ResultGroup, type ResultRow } from './Results';
import type { Perform } from './usePerform';

const SAY_ID = 'command-palette-say';
const COMPLETIONS_SHOWN = 6;

const TOP = { id: null, index: 0 };

const toRow = (entry: Entry): ResultRow => ({ ...entry, off: entry.plan.effect === null });

interface Props {
  mode: Exclude<CommandMode, 'keys'>;
  start: string;
  context: PlanContext;
  perform: Perform;
  /** Shows a result that outlives this dialog. */
  tell: (text: string) => void;
}

/** The line and what is under it: the search list, or the command line with its completions and lists. */
export function CommandBody({ mode, start, context, perform, tell }: Props) {
  const [line, setLine] = useState(start);
  /** The chosen row by its id: a list that is read again may put it in another place. */
  const [picked, setPicked] = useState<{ id: string | null; index: number }>(TOP);
  /** The question that waits for a second Enter: what was asked, word for word. */
  const [armed, setArmed] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cycle, setCycle] = useState<{ base: string; index: number } | null>(null);
  const [past, setPast] = useState<{ index: number; draft: string } | null>(null);
  const [inList, setInList] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const work = useRef<AbortController | null>(null);
  const command = mode === 'command';

  useEffect(() => {
    alive.current = true;
    input.current?.focus();
    return () => {
      alive.current = false;
      work.current?.abort();
    };
  }, []);

  useEffect(
    () =>
      onInnerEscape(() => {
        if (armed === null) return false;
        setArmed(null);
        return true;
      }),
    [armed],
  );

  const everything = useMemo(() => (command ? [] : catalog(context)), [command, context]);
  const groups = useMemo(
    () => (command ? [] : search(line, everything, context.data.needs)),
    [command, context.data.needs, everything, line],
  );
  const entries = useMemo(() => groups.flatMap((group) => group.entries), [groups]);

  const vocabulary = useMemo(() => {
    const things = [...context.data.requests.things, ...context.data.runs.things, ...context.data.tasks.things];
    return {
      actions: context.actions,
      tools: things.flatMap((thing) => (thing.tool ? [thing.tool] : [])),
      things,
      argsOf: actionArgs,
      aboutAction: (name: string) => context.readAction(name, '').label ?? 'A button of this screen',
    };
  }, [context]);
  const typedPlan = useMemo(
    () => (command ? planOf(parse(line, vocabulary), context) : null),
    [command, context, line, vocabulary],
  );
  const completions = useMemo(
    () => (command ? complete(cycle?.base ?? line, vocabulary) : []),
    [command, cycle?.base, line, vocabulary],
  );
  const listed = useMemo(() => typedPlan?.list?.things.map(thingEntry) ?? [], [typedPlan]);

  const rows = command ? listed : entries;
  const at = picked.id === null ? -1 : rows.findIndex((entry) => entry.id === picked.id);
  const active = at >= 0 ? at : Math.max(0, Math.min(picked.index, rows.length - 1));
  const pick = (index: number) => setPicked({ id: rows[index]?.id ?? null, index });
  const chosen = command && !inList ? undefined : rows[active];
  const chosenThing = inList ? typedPlan?.list?.things[active] : undefined;
  const plan: Plan | null = command ? (chosenThing ? openPlan(chosenThing) : typedPlan) : (chosen?.plan ?? null);

  const change = (text: string) => {
    // Another line means the last one is not wanted any more.
    work.current?.abort();
    setBusy(false);
    setLine(text);
    setPicked(TOP);
    setArmed(null);
    setTrouble(null);
    setCycle(null);
    setInList(false);
  };

  const run = async (next: Plan | null, asked: string) => {
    if (!next?.effect || busy) return;
    const question = `${asked}\n${next.say}`;
    if (next.outside && armed !== question) {
      setTrouble(null);
      setArmed(question);
      return;
    }
    setArmed(null);
    setTrouble(null);
    setPast(null);
    if (command && !inList) remember(line);
    if (next.effect.do === 'list') {
      pick(0);
      setInList(true);
      return;
    }
    const mine = new AbortController();
    work.current = mine;
    setBusy(true);
    let outcome: Awaited<ReturnType<Perform>>;
    try {
      outcome = await perform(next.effect, mine.signal);
    } catch (error) {
      outcome = { failed: `It broke off with an error. ${error instanceof Error ? error.message : ''}`.trim() };
    }
    const wanted = work.current === mine && !mine.signal.aborted;
    if (alive.current && wanted) setBusy(false);
    if ('dropped' in outcome) return;
    if ('failed' in outcome) {
      if (alive.current && wanted) setTrouble(outcome.failed);
      else tell(outcome.failed);
    } else if (outcome.done) tell(outcome.done);
  };

  const askedOf = (id: string | undefined) => (id ? `row ${id}` : `line ${line}`);

  const recall = (step: 1 | -1) => {
    const lines = readHistory();
    const from = past?.index ?? lines.length;
    const index = from + step;
    if (index < 0 || index > lines.length || (step === 1 && !past)) return;
    const draft = past?.draft ?? line;
    change(index === lines.length ? draft : lines[index]!);
    setPast(index === lines.length ? null : { index, draft });
  };

  const move = (step: 1 | -1) => {
    const total = rows.length;
    if (!total) return;
    setArmed(null);
    setTrouble(null);
    pick((active + step + total) % total);
  };

  const fill = (step: 1 | -1): boolean => {
    if (!completions.length || (step === -1 && !cycle)) return false;
    const index = cycle ? (cycle.index + step + completions.length) % completions.length : 0;
    const base = cycle?.base ?? line;
    change(completions[index]!.line);
    setPast(null);
    // With one choice there is nothing to go round, so the next Tab goes on with the next word.
    setCycle(completions.length > 1 ? { base, index } : null);
    return true;
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      // A held key must not answer its own question.
      if (!event.repeat) void run(plan, askedOf(chosen?.id));
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      if (command && !inList) recall(step);
      else move(step);
    } else if (event.key === 'Tab' && command) {
      if (fill(event.shiftKey ? -1 : 1)) event.preventDefault();
    } else if (event.key === 'Backspace' && command && line === '') {
      event.preventDefault();
      setMode('search');
    }
  };

  const onPick = (id: string) => {
    if (id.startsWith('fill-')) {
      const picked = completions.find((item) => `fill-${item.line}` === id);
      if (picked) change(picked.line);
      input.current?.focus();
      return;
    }
    if (command) {
      const index = listed.findIndex((entry) => entry.id === id);
      const thing = typedPlan?.list?.things[index];
      if (!thing) return;
      setInList(true);
      pick(index);
      void run(openPlan(thing), askedOf(id));
      return;
    }
    const index = entries.findIndex((entry) => entry.id === id);
    if (index < 0) return;
    pick(index);
    void run(entries[index]!.plan, askedOf(id));
  };

  const shown: ResultGroup[] = groups.map((group) => ({ ...group, rows: group.entries.map(toRow) }));
  let activeId = chosen?.id ?? null;
  if (command) {
    if (completions.length && !inList) {
      const from = Math.max(0, (cycle?.index ?? 0) - COMPLETIONS_SHOWN + 1);
      const words = line.trim() || cycle ? completions.slice(from, from + COMPLETIONS_SHOWN) : completions;
      shown.push({
        title: 'Tab fills in',
        rows: words.map((item) => ({ id: `fill-${item.line}`, label: item.label, detail: item.about })),
        more: completions.length - from - words.length,
      });
      if (cycle) activeId = `fill-${completions[cycle.index]?.line}`;
    }
    if (typedPlan?.list) {
      const { title, source, readAt, note } = typedPlan.list;
      shown.push({ title, source, readAt, note: source === 'unknown' ? null : note, rows: listed.map(toRow) });
    }
  }

  const unread = [context.data.runs, context.data.requests, context.data.tasks].find((shelf) => shelf.source === 'unknown');
  const nothing = `Nothing fits “${line.trim()}”.${unread ? ` Some lists were not read: ${unread.note}` : ''}`;
  const isEmpty = command && !line.trim();
  const say = armed
    ? `Press Enter again to go on. ${plan?.say ?? ''} It can change something outside this window.`
    : busy
      ? 'Working on it.'
      : (trouble ?? plan?.say ?? nothing);
  const kind = armed ? 'ask' : busy ? 'busy' : trouble || (!plan?.effect && !isEmpty) ? 'no' : isEmpty ? 'hint' : 'go';
  // Not announced when Enter can do nothing: the line above says why.
  const enter = plan?.effect ? <span>{armed ? 'Enter goes on' : inList ? 'Enter opens' : 'Enter does it'}</span> : null;
  const sign = { ask: '◆', busy: '…', no: '×', hint: '·', go: '↵' }[kind];

  return (
    <>
      <div className={styles.head}>
        <span className={styles.prompt} aria-hidden="true">
          {command ? ':' : '>'}
        </span>
        <label id="command-palette-label" className="sr-only" htmlFor="command-palette-input">
          {command ? 'Command line' : 'Search everything'}
        </label>
        <input
          ref={input}
          id="command-palette-input"
          className={styles.input}
          type="text"
          role="combobox"
          aria-expanded={shown.length > 0}
          aria-controls={LIST_ID}
          aria-activedescendant={activeId ? rowId(activeId) : undefined}
          aria-autocomplete="list"
          aria-describedby={SAY_ID}
          placeholder={command ? 'go map · runs failed · needs · help' : 'Search screens, runs, tasks, tools, settings and actions'}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={line}
          onChange={(event) => {
            const text = event.target.value;
            if (!command && text.startsWith(':')) setMode('command', text.slice(1));
            else {
              change(text);
              setPast(null);
            }
          }}
          onKeyDown={onKeyDown}
        />
      </div>

      <p id={SAY_ID} className={styles.say} data-kind={kind} role="status">
        <span aria-hidden="true">{sign}</span>
        <span>{say}</span>
      </p>

      <div className={styles.body}>
        <Results label={command ? 'Completions and lists' : 'Search results'} groups={shown} activeId={activeId} onPick={onPick} />
      </div>

      <footer className={styles.foot}>
        {command ? (
          <>
            <span>Tab fills in</span>
            <span>{inList ? '↑ ↓ choose' : '↑ ↓ earlier lines'}</span>
            {enter}
          </>
        ) : (
          <>
            <span>: command line</span>
            <span>↑ ↓ choose</span>
            {enter}
          </>
        )}
        <span>Esc {armed ? 'takes it back' : 'closes'}</span>
      </footer>
    </>
  );
}
