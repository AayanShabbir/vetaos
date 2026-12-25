import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../../actions/namedActions';
import BriefLab from '../../../lab/brief';
import { LOOK_MS } from '../visit';

const KEY = 'vetaos.brief.lastVisit';
const Path = () => (
  <output data-testid="path">{useLocation().pathname + useLocation().search}</output>
);
const lab = async (state = '') => {
  const view = render(
    <MemoryRouter initialEntries={[`/lab/brief${state}`]}>
      <BriefLab />
      <Path />
    </MemoryRouter>,
  );
  // The example requests answer a moment later.
  await act(async () => {});
  return view;
};

beforeEach(() => {
  window.localStorage.clear();
  // jsdom has no canvas and says so at each call.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

describe('Brief', () => {
  it('has one hero, at most seven lines, and says that its day is a sample', async () => {
    const { container } = await lab('?state=night');
    expect(container.querySelectorAll('[data-hero]')).toHaveLength(1);
    expect(within(screen.getByTestId('brief-matters')).getAllByRole('listitem')).toHaveLength(7);
    expect(screen.getByTestId('brief-hero')).toHaveAttribute('data-state', 'sample');
  });

  it('gives another first step in the morning than at night', async () => {
    await lab('?state=morning');
    const step = screen.getByTestId('brief-first');
    expect(step).toHaveTextContent('Define export contract');
    fireEvent.click(screen.getByRole('button', { name: 'Night' }));
    expect(step).toHaveTextContent('It is due before the day ends.');
    expect(pressAction('brief.phase', 'noon')).toMatchObject({ ok: false });
  });

  it('reads out one block on focus', async () => {
    await lab('?state=night');
    fireEvent.focus(screen.getByTestId('brief-block-you-7'));
    expect(screen.getByTestId('brief-readout')).toHaveTextContent('16:48');
  });

  it('names its actions', async () => {
    await lab();
    expect(listActions().filter((name) => name.startsWith('brief.'))).toEqual([
      'brief.first',
      'brief.open',
      'brief.openBlock',
      'brief.openChange',
      'brief.phase',
    ]);
  });
});

describe('in the desktop app', () => {
  afterEach(() => Reflect.deleteProperty(window, 'vetaosDesktop'));

  it('mixes no sample into the lines, and names what was not read', async () => {
    Object.assign(window, { vetaosDesktop: {} });
    await lab();
    const matters = screen.getByTestId('brief-matters');
    expect(matters).toHaveAttribute('data-state', 'unknown');
    expect(matters).toHaveTextContent('School was not read');
    expect(matters).not.toHaveTextContent(/due today|KITE|NVDA/);
    expect(screen.getByTestId('brief-first')).toHaveTextContent('No first step to suggest');
  });
});

describe('each link opens the screen it names', () => {
  afterEach(() => Reflect.deleteProperty(window, 'vetaosDesktop'));

  it.each([
    ['github', 'GitHub', '/engine/github'],
    ['school', 'School', '/school'],
    ['life', 'Life', '/life'],
    ['fitness', 'Fitness', '/fitness'],
    ['money', 'Money', '/money'],
  ])('%s that was not read', async (id, name, path) => {
    Object.assign(window, { vetaosDesktop: {} });
    await lab();
    const line = screen.getByTestId(`brief-line-unread:${id}`);
    expect(line).toHaveAccessibleName(expect.stringContaining(`Opens ${name}`));
    fireEvent.click(line);
    expect(screen.getByTestId('path')).toHaveTextContent(path);
  });

  it.each([
    ['inbox:waiting', 'Opens Inbox', '/inbox'],
    ['school:today', 'Opens School', '/school'],
    ['life:routine', 'Opens Life', '/life?life=goals'],
  ])('%s of the sample', async (id, name, path) => {
    await lab('?state=night');
    const line = screen.getByTestId(`brief-line-${id}`);
    expect(line).toHaveAccessibleName(expect.stringContaining(name));
    fireEvent.click(line);
    expect(screen.getByTestId('path')).toHaveTextContent(path);
  });
});

describe('the last visit', () => {
  it('is not known the first time', async () => {
    await lab('?state=first');
    const panel = screen.getByTestId('brief-changes');
    expect(panel).toHaveAttribute('data-state', 'unknown');
    expect(panel).not.toHaveTextContent(/\d/);
  });

  it('is kept on leaving, but not after a short look', async () => {
    const clock = vi.spyOn(Date, 'now');
    const start = Date.parse('2026-12-25T12:00:00Z');
    clock.mockReturnValue(start);
    (await lab()).unmount();
    expect(window.localStorage.getItem(KEY)).toBeNull();
    const view = await lab();
    clock.mockReturnValue(start + LOOK_MS);
    view.unmount();
    expect(window.localStorage.getItem(KEY)).toContain('task:demo-t06');
    await lab();
    expect(screen.getByTestId('brief-changes')).toHaveTextContent(
      'Nothing moved in what was read.',
    );
  });

  it('is not touched by the staged states of the lab', async () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
    const view = await lab('?state=night');
    clock.mockReturnValue(LOOK_MS * 2);
    view.unmount();
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });
});
