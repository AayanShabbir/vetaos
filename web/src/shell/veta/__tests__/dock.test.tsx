import { readdirSync, readFileSync } from 'node:fs';
import { useEffect } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { AthenaDrawer } from '../../AthenaDrawer';
import { StationProvider, useStation } from '../../useStation';
import type { VetaClient, VetaDelta } from '../client';
import type { RenderVetaAvatar } from '../VetaPanel';
import { VetaPage } from '../VetaPage';

const drawer = () => document.getElementById('veta-ai-drawer')!;
const input = () => document.getElementById('veta-ai-input') as HTMLInputElement;

function renderApp(path = '/school') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

function scripted(deltas: readonly VetaDelta[], rest: Partial<VetaClient> = {}): VetaClient {
  return {
    feed: 'SAMPLE',
    async *ask() {
      yield* deltas;
    },
    ...rest,
  };
}

function Where() {
  const { activeTab } = useStation();
  return <output data-testid="where">{activeTab}</output>;
}

function renderDrawer(client: VetaClient, renderAvatar?: RenderVetaAvatar) {
  render(
    <MemoryRouter initialEntries={['/school?ai=open']}>
      <StationProvider vetaClient={client}>
        <Where />
        <AthenaDrawer renderAvatar={renderAvatar} />
      </StationProvider>
    </MemoryRouter>,
  );
}

describe('Ask Veta in the app', () => {
  it('says that it is offline, keeps the message as not sent, and invents no answer', async () => {
    const user = userEvent.setup();
    renderApp();
    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    expect(document.getElementById('veta-ai-state')).toHaveTextContent('Offline: no brain connected yet');
    expect(within(drawer()).getByTestId('veta-feed')).toHaveTextContent('UNKNOWN');

    await user.type(input(), 'What is due?{Enter}');
    const turn = await within(drawer()).findByTestId('veta-turn');
    expect(turn).toHaveTextContent('What is due?');
    expect(turn).toHaveTextContent('Not sent');
    expect(turn).toHaveTextContent('Veta has no brain connected yet.');
    expect(drawer()).not.toHaveTextContent(/noted/);
    expect(input()).toHaveValue('');

    await user.click(within(turn).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(within(drawer()).getByTestId('veta-turn')).toHaveTextContent('tried 2 times'));
    expect(input()).toHaveFocus();
  });

  it('offers no prompts that nobody can answer', () => {
    renderApp('/school?ai=open');
    expect(drawer()).toHaveTextContent('No messages yet');
    expect(document.getElementById('veta-ai-chips')).toBeNull();
  });

  it('keeps a question asked in Spotlight', async () => {
    renderApp();
    fireEvent.keyDown(window, { code: 'Space', metaKey: true });
    fireEvent.change(document.getElementById('veta-spotlight-input')!, { target: { value: 'From Spotlight' } });
    fireEvent.submit(document.getElementById('veta-spotlight-form')!);
    expect(await within(drawer()).findByTestId('veta-turn')).toHaveTextContent('From Spotlight');
  });

  it('moves the focus in on open, and back to the opener on close', async () => {
    const user = userEvent.setup();
    renderApp();
    const opener = document.querySelector<HTMLElement>('[data-testid="menubar-athena"]')!;
    await user.click(opener);
    expect(input()).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(drawer()).toHaveAttribute('hidden');
    expect(opener).toHaveFocus();

    // Spotlight is gone when the drawer closes, so the Veta button takes the focus.
    fireEvent.keyDown(window, { code: 'Space', metaKey: true });
    fireEvent.change(document.getElementById('veta-spotlight-input')!, { target: { value: 'Hi' } });
    fireEvent.submit(document.getElementById('veta-spotlight-form')!);
    expect(input()).toHaveFocus();
    await user.click(document.querySelector('[data-testid="athena-close"]')!);
    expect(opener).toHaveFocus();
  });

  it('leaves the focus alone when the owner already moved on', async () => {
    renderApp();
    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    const elsewhere = document.querySelector<HTMLElement>('[data-testid="dock-money"]')!;
    elsewhere.focus();
    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    expect(elsewhere).toHaveFocus();
  });

  it('shows a talk button that cannot be used and says why', () => {
    renderApp('/school?ai=open');
    const talk = screen.getByRole('button', { name: 'Hold to talk' });
    expect(talk).toHaveAttribute('aria-disabled', 'true');
    expect(talk).toHaveAccessibleDescription('No voice yet');
  });
});

describe('Veta with an answering client', () => {
  it('gives the avatar her state, and only while the drawer is open', async () => {
    const avatar = vi.fn<RenderVetaAvatar>(({ state }) => <i data-testid="avatar">{state}</i>);
    renderDrawer(scripted([{ type: 'text', text: 'Hi' }, { type: 'done' }]), avatar);
    expect(screen.getByTestId('avatar')).toHaveTextContent('idle');
    expect(screen.queryByTestId('veta-avatar-placeholder')).toBeNull();
    fireEvent.click(screen.getByTestId('athena-close'));
    expect(screen.queryByTestId('avatar')).toBeNull();
  });

  it('offers the station prompts once somebody can answer', async () => {
    renderDrawer(scripted([{ type: 'text', text: 'Hi' }, { type: 'done' }]));
    const [first] = within(document.getElementById('veta-ai-chips')!).getAllByRole('button');
    fireEvent.click(first!);
    expect(await screen.findByText('Hi')).toBeInTheDocument();
  });

  it('shows markup as text and opens a source in its place, but no outside address', async () => {
    const user = userEvent.setup();
    renderDrawer(
      scripted([
        { type: 'text', text: '<img src=x onerror=alert(1)> **plain**' },
        { type: 'source', source: { id: '1', label: 'Plan', path: '/engine/plan' } },
        { type: 'source', source: { id: '2', label: 'Outside', path: '//example.com' } },
        { type: 'done' },
      ]),
    );
    await user.type(input(), 'Hi{Enter}');
    const turn = await screen.findByText(/onerror/);
    expect(turn).toHaveTextContent('<img src=x onerror=alert(1)> **plain**');
    expect(drawer().querySelector('img')).toBeNull();
    const [plan, outside] = screen.getAllByTestId('veta-source');
    expect(outside).not.toHaveAttribute('href');
    await user.click(plan!);
    expect(screen.getByTestId('where')).toHaveTextContent('plan');
  });

  it('never confirms by Enter in the input, and confirms by its own button', async () => {
    const user = userEvent.setup();
    const decide = vi.fn(() => Promise.resolve({ ok: true } as const));
    const action: VetaDelta = { type: 'action', action: { confirmId: 'c1', say: 'Move a task', changes: ['Due date to tomorrow'] } };
    renderDrawer(scripted([action, { type: 'done' }], { decide }));
    await user.type(input(), 'Move it{Enter}');
    const card = await screen.findByTestId('veta-action');
    expect(card).toHaveTextContent('Due date to tomorrow');
    expect(input()).toHaveFocus();
    await user.keyboard('{Enter}{Enter}');
    expect(decide).not.toHaveBeenCalled();
    expect(card.closest('form')).toBeNull();

    await user.click(within(card).getByRole('button', { name: 'Confirm' }));
    expect(decide).toHaveBeenCalledExactlyOnceWith('c1', 'confirm');
    await waitFor(() => expect(card).toHaveTextContent('Confirmed by you'));
    expect(card).toHaveFocus();
    expect(within(card).queryByRole('button')).toBeNull();
  });

  it('cancels without confirming', async () => {
    const user = userEvent.setup();
    const decide = vi.fn(() => Promise.resolve({ ok: true } as const));
    renderDrawer(scripted([{ type: 'action', action: { confirmId: 'c1', say: 'Move', changes: ['Date'] } }, { type: 'done' }], { decide }));
    await user.type(input(), 'Move it{Enter}');
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('veta-action')).toHaveTextContent('Cancelled by you, nothing changed');
    expect(decide).toHaveBeenCalledExactlyOnceWith('c1', 'cancel');
  });

  it('keeps the draft while she answers, and Stop ends the answer', async () => {
    const user = userEvent.setup();
    renderDrawer({
      feed: 'SAMPLE',
      async *ask(_text, _screen, signal) {
        yield { type: 'text', text: 'Still going' };
        await new Promise((resolve) => signal.addEventListener('abort', resolve));
      },
    });
    await user.type(input(), 'Go{Enter}');
    await screen.findByText('Still going');
    await user.type(input(), 'Next{Enter}');
    expect(input()).toHaveValue('Next');
    expect(screen.getByRole('alert')).toHaveTextContent('your text stays here');
    await user.click(screen.getByRole('button', { name: /Stop/ }));
    expect(screen.getByTestId('veta-turn')).toHaveTextContent('Stopped by you');
    expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull();
    expect(input()).toHaveFocus();
  });

  it('does not repeat "still answering" for an answer the owner did not interrupt', async () => {
    const user = userEvent.setup();
    let ask!: (text: string) => void;
    function Spotlight() {
      const { openAthena } = useStation();
      useEffect(() => {
        ask = openAthena;
      }, [openAthena]);
      return null;
    }
    const client: VetaClient = {
      feed: 'SAMPLE',
      async *ask(_text, _screen, signal) {
        yield { type: 'state', state: 'thinking' };
        await new Promise((resolve) => signal.addEventListener('abort', resolve));
      },
    };
    render(
      <MemoryRouter initialEntries={['/school?ai=open']}>
        <StationProvider vetaClient={client}>
          <Spotlight />
          <AthenaDrawer />
        </StationProvider>
      </MemoryRouter>,
    );
    await user.type(input(), 'One{Enter}');
    await user.type(input(), 'Two{Enter}');
    expect(screen.getByRole('alert')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Stop/ }));
    await act(async () => ask('From Spotlight'));
    expect(screen.getByRole('button', { name: /Stop/ })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('follows the end of a growing answer, and stays still after a scroll up', async () => {
    const gates: Array<() => void> = [];
    renderDrawer({
      feed: 'SAMPLE',
      async *ask() {
        for (const text of ['a', 'b', 'c']) {
          yield { type: 'text', text };
          await new Promise<void>((resolve) => gates.push(resolve));
        }
        yield { type: 'done' };
      },
    });
    const log = document.getElementById('veta-ai-messages')!;
    let height = 1000;
    Object.defineProperties(log, { scrollHeight: { get: () => height }, clientHeight: { get: () => 200 } });
    const grow = async (to: number) => {
      height = to;
      await act(async () => gates.at(-1)!());
    };
    fireEvent.change(input(), { target: { value: 'Go' } });
    await act(async () => fireEvent.submit(document.getElementById('veta-ai-form')!));
    await grow(1500);
    expect(log.scrollTop).toBe(1500);

    log.scrollTop = 400;
    fireEvent.scroll(log);
    await grow(2000);
    expect(log.scrollTop).toBe(400);
    fireEvent.click(screen.getByRole('button', { name: 'Go to the end' }));
    expect(log.scrollTop).toBe(2000);
  });
});

describe('VetaPage', () => {
  it('is the same chat with ids of its own', async () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <StationProvider>
          <VetaPage />
          <AthenaDrawer />
        </StationProvider>
      </MemoryRouter>,
    );
    fireEvent.change(document.getElementById('veta-page-input')!, { target: { value: 'Hello' } });
    fireEvent.submit(document.getElementById('veta-page-form')!);
    expect(await screen.findAllByText('Hello')).toHaveLength(2);
    const ids = [...document.querySelectorAll('[id]')].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('the scripted client', () => {
  it('is imported by the lab only', () => {
    const files = (readdirSync('src', { recursive: true }) as string[]).filter(
      (file) => /\.tsx?$/.test(file) && !file.startsWith('lab/') && !file.includes('__tests__'),
    );
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => /lab\/dock|scriptedClient/.test(readFileSync(`src/${file}`, 'utf8')))).toEqual([]);
  });
});
