import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../../actions/namedActions';
import InboxLab from '../../../lab/inbox';
import type { Ask, Inbox } from '../asks';
import { InboxView } from '../InboxStation';

const ask = (id: string, holds = 0): Ask => ({
  id,
  origin: 'Plan',
  want: 'a yes',
  title: `Title ${id}`,
  question: 'Start?',
  about: null,
  who: null,
  since: null,
  holds: Array.from({ length: holds }, (_, index) => ({
    id: `${id}-${index}`,
    title: `Held ${index}`,
    who: null,
    after: [id.split(':')[1]!],
    depth: 1,
  })),
  then: 'It goes on',
  holdsNote: 'Holds nothing else.',
  state: 'sample',
  asOf: null,
  facts: [],
  proof: [],
  files: [],
  confirm: 'Approve it there.',
  place: { path: `/engine/${id}` },
});
const inboxOf = (asks: Ask[]): Inbox => ({
  asks,
  readers: [
    {
      id: 'plan',
      name: 'Plan',
      wants: 'Tasks to send',
      place: { path: '/engine/plan' },
      source: { state: 'sample', asOf: null },
      asks: asks.length,
      note: null,
    },
    {
      id: 'clipping',
      name: 'Clipping',
      wants: 'Clips to review',
      place: null,
      source: { state: 'unknown', asOf: null, reason: 'Not kept.' },
      asks: null,
      note: 'Not kept.',
    },
  ],
  source: { state: 'sample', asOf: null, reason: 'Not read: Clipping.' },
});
const three = inboxOf([ask('plan:a', 2), ask('plan:b', 1), ask('plan:c')]);
const go = vi.fn();
const view = (inbox = three) => <InboxView inbox={inbox} now={0} go={go} />;
const row = (id: string) => screen.getByTestId(`inbox-row-${id}`);
const key = (name: string, target: Element = document.activeElement ?? document.body) =>
  fireEvent.keyDown(target, { key: name });

beforeEach(() => go.mockClear());

describe('Inbox keys', () => {
  it('moves with j and k, stops at both ends and shows the evidence', () => {
    render(view());
    expect(row('plan:a')).toHaveAttribute('aria-current', 'true');
    key('k');
    expect(row('plan:a')).toHaveFocus();
    key('j');
    key('j');
    key('j');
    expect(row('plan:c')).toHaveFocus();
    expect(within(screen.getByTestId('inbox-evidence')).getByText('Title plan:c')).toBeVisible();
    key('Home');
    expect(row('plan:a')).toHaveFocus();
  });

  it('opens with Enter, once, and only the picked one', () => {
    render(view());
    key('j');
    key('Enter');
    expect(go).toHaveBeenCalledExactlyOnceWith({ path: '/engine/plan:b' });
  });

  it('leaves keys alone in a text field, with a modifier, and under a dialog', () => {
    const { container } = render(
      <>
        {view()}
        <input aria-label="field" />
      </>,
    );
    key('j', screen.getByLabelText('field'));
    fireEvent.keyDown(document.body, { key: 'j', metaKey: true });
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    container.append(modal);
    key('j', document.body);
    expect(row('plan:a')).toHaveAttribute('aria-current', 'true');
  });

  it('does not open the picked row when Enter is meant for another button', () => {
    render(
      <>
        {view()}
        <button type="button">Other</button>
      </>,
    );
    key('Enter', screen.getByRole('button', { name: 'Other' }));
    expect(go).not.toHaveBeenCalled();
  });
});

describe('what a row and its evidence claim', () => {
  const NOW = Date.parse('2026-12-25T12:00:00Z');
  const show = (over: Partial<Ask>) =>
    render(<InboxView inbox={inboxOf([{ ...ask('plan:a'), ...over }])} now={NOW} go={go} />);

  it('never shows a held count that nobody records as 0', () => {
    show({ holds: null, holdsNote: 'Nobody records it.' });
    expect(row('plan:a')).toHaveTextContent('not known how many held');
    expect(row('plan:a')).not.toHaveTextContent('0');
    expect(screen.getByTestId('inbox-evidence')).toHaveTextContent('Nobody records it.');
  });

  it('shows the age of its own source beside the evidence', () => {
    show({ state: 'stale', asOf: new Date(Date.now() - 3.5 * 3_600_000).toISOString() });
    expect(
      screen.getByTestId('inbox-evidence').querySelector('[data-part="truth"]'),
    ).toHaveTextContent(/STALE\s*3\s*h/);
  });
});

describe('Inbox actions', () => {
  it('has no way to approve: the only actions pick and open', () => {
    render(view());
    expect(listActions().filter((name) => name.startsWith('inbox.'))).toEqual([
      'inbox.open',
      'inbox.pick',
    ]);
    expect(screen.queryByRole('button', { name: /approve|merge|confirm|send/i })).toBeNull();
  });

  it('offers a look at each screen that was not read, and nothing where there is none', () => {
    render(view(inboxOf([])));
    expect(listActions().filter((name) => name.startsWith('inbox.'))).toEqual(['inbox.look']);
    fireEvent.click(screen.getByRole('button', { name: /Plan/ }));
    expect(go).toHaveBeenCalledExactlyOnceWith({ path: '/engine/plan' });
    expect(pressAction('inbox.look', 'clipping')).toMatchObject({ ok: false });
  });

  it('refuses an item that is gone', () => {
    render(view());
    expect(pressAction('inbox.open', 'plan:z')).toMatchObject({ ok: false });
    expect(go).not.toHaveBeenCalled();
  });

  it('moves to the next one when the picked one is answered', () => {
    const { rerender } = render(view());
    key('j');
    rerender(view(inboxOf([ask('plan:a', 2), ask('plan:c')])));
    expect(row('plan:c')).toHaveAttribute('aria-current', 'true');
  });
});

describe('/lab/inbox', () => {
  const lab = async (state = '') => {
    const view = render(
      <MemoryRouter initialEntries={[`/lab/inbox${state}`]}>
        <InboxLab />
      </MemoryRouter>,
    );
    // The example requests answer a moment later.
    await act(async () => {});
    return view;
  };

  it('reads the real stores, with one hero and no red', async () => {
    const { container } = await lab();
    expect(row('request:example-1')).toBeInTheDocument();
    expect(screen.getByTestId('inbox-words')).toHaveTextContent(
      '6 decisions wait for you. The first one frees 3 of 5 tasks known to wait.',
    );
    expect(container.querySelectorAll('[data-hero]')).toHaveLength(1);
    expect(screen.queryByText('▲')).toBeNull();
    expect(screen.getByTestId('inbox-reader-clipping')).toHaveTextContent('not knownUNKNOWN');
  });

  it('says not known when nothing answered', async () => {
    await lab('?state=unknown');
    expect(screen.getByTestId('inbox-words')).toHaveTextContent(
      'Not known if anything waits for you.',
    );
    expect(screen.getByTestId('inbox-open-gate')).not.toHaveTextContent('Asks nothing');
  });
});
