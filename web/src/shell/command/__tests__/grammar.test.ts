import { describe, expect, it } from 'vitest';
import type { Thing } from '../data';
import { match } from '../fuzzy';
import { complete, parse, type CompletionSource } from '../grammar';
import { findScreen } from '../screens';

const thing = (id: string, title: string): Thing => ({
  kind: 'run', id, title, tool: 'Codex', state: 'failed', word: 'Failed', tone: 'fail', at: null, needsOwner: false, row: null, screen: 'approval',
});
const WORDS: CompletionSource = {
  actions: ['map.stopRun', 'page.reread', 'shell.sidebar'],
  tools: ['Codex', 'Newtool'],
  things: [thing('run-1', 'Repair the clock'), thing('run-2', 'Read the ledger')],
  argsOf: (name) => (name === 'page.reread' ? [{ arg: 'ledger', label: 'Read the ledger again' }] : []),
  aboutAction: (name) => (name === 'map.stopRun' ? 'Stop the run' : name),
};
const read = (line: string) => parse(line, WORDS);
const command = (line: string) => {
  const parsed = read(line);
  return parsed.ok ? parsed.command : parsed.why;
};
const fills = (line: string) => complete(line, WORDS).map((item) => item.line);

describe('parse', () => {
  it.each([
    ['go map', { verb: 'go', screen: 'map' }],
    ['  :GO   Life   week ', { verb: 'go', screen: 'Life week' }],
    ['runs', { verb: 'runs', filter: null, tool: null }],
    ['runs failed', { verb: 'runs', filter: 'failed', tool: null }],
    ['runs codex', { verb: 'runs', filter: null, tool: 'Codex' }],
    ['runs waiting claude code', { verb: 'runs', filter: 'waiting', tool: 'Claude' }],
    ['runs running newtool', { verb: 'runs', filter: 'running', tool: 'Newtool' }],
    ['open run-1', { verb: 'open', target: 'run-1' }],
    ['needs', { verb: 'needs' }],
    ['mute', { verb: 'mute' }],
    ['motion calm', { verb: 'motion', level: 'calm' }],
    ['help', { verb: 'help' }],
    ['map.stopRun', { verb: 'press', name: 'map.stopRun', arg: '' }],
    ['MAP.STOPRUN run 7', { verb: 'press', name: 'map.stopRun', arg: 'run 7' }],
  ])('reads “%s”', (line, expected) => {
    expect(command(line)).toEqual(expected);
  });

  it.each([
    ['go', /which screen/],
    ['open', /what to open/],
    ['motion fast', /full, calm or still/],
    ['motion', /full, calm or still/],
    ['needs now', /takes nothing after it/],
    ['runs faild', /not a state or a tool/],
    ['runs failed nobody', /not a tool/],
    ['map.stop', /not on this screen.*map\.stopRun/],
    ['constructor', /not a command/],
    ['toString', /not a command/],
    ['alert(1)', /not a command/],
    ['runs failed | open | open', /Only one pipe/],
    ['| open', /list before the pipe/],
    ['go map | open', /Only “runs” and “needs”/],
    ['runs failed | go map', /only “open”/],
    ['runs failed | open run-1', /only “open”/],
  ])('says why “%s” is no command', (line, reason) => {
    expect(command(line)).toMatch(reason);
  });

  it('knows an empty line from a wrong one, and reads one pipe', () => {
    expect(read(' : ')).toMatchObject({ ok: false, empty: true });
    expect(read('runs failed | open')).toMatchObject({ ok: true, pipeOpen: true, command: { verb: 'runs', filter: 'failed' } });
    expect(read('needs|open')).toMatchObject({ ok: true, pipeOpen: true });
  });
});

describe('complete', () => {
  it('fills in commands, actions and what follows them', () => {
    expect(fills('')).toEqual(expect.arrayContaining(['go ', 'needs', 'map.stopRun', 'page.reread ']));
    expect(fills('mo')[0]).toBe('motion ');
    expect(fills('stop')[0]).toBe('map.stopRun');
    expect(fills('go pipe')[0]).toBe('go pipelines');
    expect(fills('runs f')[0]).toBe('runs failed');
    expect(fills('runs failed co')[0]).toBe('runs failed codex');
    expect(fills('open clock')).toEqual(['open run-1']);
    expect(fills('page.reread ')).toEqual(['page.reread ledger']);
    expect(fills('runs failed |')).toEqual(['runs failed | open']);
  });

  it('has nothing for a whole line, so Tab can leave the field', () => {
    expect(fills('runs failed | open')).toEqual([]);
    expect(fills('page.reread ledger')).toEqual([]);
    expect(fills('nonsense here')).toEqual([]);
  });

  it('only offers lines that parse, apart from the ones that need one more word', () => {
    for (const line of ['', 'go ', 'runs ', 'runs waiting ', 'motion ', 'open ', 'page.reread ', 'runs | ']) {
      for (const item of complete(line, WORDS)) {
        const parsed = read(item.line);
        expect(parsed.ok || item.line.endsWith(' '), item.line).toBe(true);
      }
    }
  });
});

describe('match', () => {
  const score = (query: string, text: string) => match(query, text)?.score ?? -Infinity;
  it('puts the start of the text before the start of a word, and that before the middle', () => {
    expect(score('map', 'Map')).toBeGreaterThan(score('map', 'Engine map'));
    expect(score('map', 'Engine map')).toBeGreaterThan(score('map', 'Remapped'));
  });
  it('finds letters in order, but not letters spread over a sentence', () => {
    expect(match('ppl', 'pipelines')?.at).toEqual([0, 2, 4]);
    expect(match('zz', 'pipelines')).toBeNull();
    expect(match('ews', 'Every word in this long sentence')).toBeNull();
  });
  it('needs every word, in any order', () => {
    expect(match('week life', 'life week')).not.toBeNull();
    expect(match('life month', 'life week')).toBeNull();
  });
});

describe('findScreen', () => {
  it.each([['map', 'topology'], ['topology', 'topology'], ['Run and approval', 'approval'], ['pipe', 'pipelines'], ['settings about', 'settings about'], ['week', 'life week']])(
    'takes “%s” to %s',
    (text, name) => {
      expect(findScreen(text)?.name).toBe(name);
    },
  );
  it('has no screen for other words', () => {
    expect(findScreen('atlantis')).toBeNull();
    expect(findScreen(' ')).toBeNull();
  });
});
