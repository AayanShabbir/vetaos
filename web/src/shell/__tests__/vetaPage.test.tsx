import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../App';
import { describeAction, pressAction } from '../../actions/namedActions';
import { readFileSync } from 'node:fs';
import { ENGINE_TAB_ORDER } from '../../data/shell';
import { AppRouteTree } from '../../routes';
import { ViewportShell } from '../ViewportShell';
import { StationProvider } from '../useStation';
import type { VetaClient, VetaScreen } from '../veta/client';
import type { RenderVetaAvatar } from '../veta/VetaPanel';

const start = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
const press = (key: string, init = {}) => fireEvent.keyDown(document.activeElement ?? window, { key, ...init });
const page = () => document.getElementById('veta-page');
const input = () => document.getElementById('veta-page-input');
const openPage = () => act(() => void pressAction('veta.page'));

describe('the /veta page', () => {
  it('is hers while the chat is empty, and gives the room to the chat once there is one', () => {
    start('/veta');
    const stage = page()!.querySelector('[data-size="page"]')!;
    expect(stage).not.toHaveAttribute('data-talk');
    fireEvent.change(input()!, { target: { value: 'Hello' } });
    fireEvent.submit(input()!.closest('form')!);
    expect(stage).toHaveAttribute('data-talk', 'true');

    // jsdom has no layout, so the two sizes are read where they are written.
    const css = readFileSync(`${process.cwd()}/src/shell/veta/Veta.module.css`, 'utf8');
    expect(css).toMatch(/\.stage\[data-size='page'\] \{\s*flex-basis: 45%;\s*transition: flex-basis/);
    expect(css).toMatch(/\.stage\[data-size='page'\]\[data-talk\] \{\s*flex-basis: 38%;/);
  });

  it('is a place of its own in the frame, and no station is chosen', () => {
    start('/engine/plan');
    openPage();
    expect(document.getElementById('veta-station-name')).toHaveTextContent('Veta');
    expect(document.getElementById('v4-active-tab-name')).toHaveTextContent('Veta');
    expect(screen.getByTestId('dock-veta')).toHaveAttribute('aria-current', 'page');
    expect(document.querySelectorAll('#prism-dock [aria-current="page"]')).toHaveLength(1);
    expect(screen.getByTestId('veta-from')).toHaveTextContent('from Engine · Plan');
    expect(document.documentElement.dataset).toMatchObject({ domain: 'veta', space: 'apple' });
    expect(describeAction('shell.back')?.label).toBe('Back to Engine · Plan');
    (document.activeElement as HTMLElement).blur();
    press('?');
    expect(screen.getByTestId('key-sheet')).toHaveTextContent('Back to Engine · Plan');
  });

  it('has no screen below it when its address was opened', () => {
    start('/veta');
    expect(screen.getByRole('heading', { level: 1, name: 'Veta' })).toBeInTheDocument();
    expect(document.getElementById('panel-life')).toBeNull();
    expect(document.getElementById('veta-ai-drawer')).toBeNull();
    expect(screen.queryByTestId('veta-from')).toBeNull();
    expect(screen.getByTestId('dock-life')).toHaveAttribute('aria-current', 'false');
    expect(describeAction('shell.back')?.label).toBe('Back to Life');
    press('Escape');
    expect(document.getElementById('panel-life')).toBeInTheDocument();
  });

  it('opens from its entry in the rail', () => {
    start('/school');
    fireEvent.click(screen.getByTestId('dock-veta'));
    expect(input()).toHaveFocus();
    press('Escape');
    expect(document.getElementById('panel-school')).not.toHaveAttribute('hidden');
    expect(screen.getByTestId('dock-school')).toHaveAttribute('aria-current', 'page');
  });

  it('opens by name with the input ready, and Escape goes back to where it was opened', () => {
    start('/engine/plan');
    openPage();
    expect(input()).toHaveFocus();
    press('Escape');
    expect(page()).toBeNull();
    expect(document.getElementById('panel-plan')).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Plan' }));
  });

  it('keeps the way from Engine back to its station', () => {
    start('/school');
    press('2');
    openPage();
    press('Escape');
    press('Escape');
    expect(document.documentElement.dataset.domain).toBe('school');
  });

  it('gives every request for the drawer to the input of the page, and opens no drawer later', () => {
    start('/money');
    openPage();
    screen.getByTestId('menubar-athena').focus();
    press('j', { ctrlKey: true });
    expect(input()).toHaveFocus();
    press('Escape');
    expect(document.getElementById('panel-money')).toBeInTheDocument();
    expect(document.getElementById('veta-ai-drawer')).toHaveAttribute('hidden');
  });

  it('closes the command line first, then the page', () => {
    start('/veta');
    press(':');
    press('Escape');
    expect(page()).toBeInTheDocument();
    press('Escape');
    expect(document.getElementById('panel-life')).toBeInTheDocument();
  });

  it('draws one avatar at a time, in the drawer or on the page', () => {
    const avatar = vi.fn<RenderVetaAvatar>(({ size }) => <i data-testid="avatar">{size}</i>);
    render(
      <MemoryRouter initialEntries={['/school?ai=open']}>
        <AppRouteTree gallery={() => null} shell={<ViewportShell renderAvatar={avatar} />} />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('avatar')).toHaveTextContent('dock');
    openPage();
    expect(screen.getByTestId('avatar')).toHaveTextContent('page');
  });

  it('waits until a window over the app is closed', () => {
    start('/school');
    const over = document.createElement('div');
    over.setAttribute('role', 'dialog');
    over.setAttribute('aria-modal', 'true');
    document.body.append(over);
    openPage();
    expect(page()).toBeNull();
    expect(pressAction('veta.page')).toEqual({ ok: false, reason: 'Close the open window first.' });
    over.remove();
    openPage();
    expect(page()).toBeInTheDocument();
  });
});

describe('the screen below /veta', () => {
  it('stays the same element, hidden and inert, and gives back the pane and the focus', () => {
    start('/life');
    fireEvent.click(document.querySelector('[data-testid="life-tab-week"]')!);
    const tab = document.querySelector<HTMLElement>('[data-testid="life-tab-week"]')!;
    tab.focus();
    const panel = document.getElementById('panel-life')!;
    openPage();
    expect(document.getElementById('panel-life')).toBe(panel);
    expect(panel).toHaveAttribute('hidden');
    expect(panel).toHaveAttribute('inert');
    expect(panel).toHaveAttribute('aria-hidden', 'true');
    press('Escape');
    expect(document.getElementById('panel-life')).toBe(panel);
    expect(panel).not.toHaveAttribute('hidden');
    expect(panel).not.toHaveAttribute('inert');
    expect(document.querySelector('[data-testid="life-tab-week"]')).toHaveAttribute('aria-selected', 'true');
    expect(tab).toHaveFocus();
  });

  it('hears no key, but the shell still does and typing is not stopped', () => {
    start('/engine/plan');
    const heard = vi.fn();
    openPage();
    window.addEventListener('keydown', heard, true);
    document.addEventListener('keydown', heard, true);
    document.addEventListener('keydown', heard);
    window.addEventListener('keydown', heard);
    try {
      screen.getByTestId('dock-veta').focus();
      for (const key of ['a', ' ', 'Enter', 'ArrowDown', 'm']) press(key);
      input()!.focus();
      // True: nobody prevented it, so the browser goes on and types.
      expect(press('a')).toBe(true);
      expect(heard).not.toHaveBeenCalled();
      (document.activeElement as HTMLElement).blur();
      press('5');
      expect(document.querySelector('[data-v4-panel].is-active')).toHaveAttribute('id', `panel-${ENGINE_TAB_ORDER[4]}`);
      expect(page()).toBeNull();
    } finally {
      window.removeEventListener('keydown', heard, true);
      document.removeEventListener('keydown', heard, true);
      document.removeEventListener('keydown', heard);
      window.removeEventListener('keydown', heard);
    }
  });

  it('is opened again by its station, with the Engine tab that is below', () => {
    start('/engine/plan');
    openPage();
    fireEvent.click(screen.getByTestId('dock-engine'));
    expect(document.getElementById('panel-plan')).not.toHaveAttribute('hidden');
  });

  it.each([
    ['/engine/plan', { station: 'engine', tab: 'plan', label: 'Engine · Plan', path: '/engine/plan' }],
    ['/veta', { station: 'veta', tab: 'veta', label: 'Veta', path: '/veta' }],
  ])('is what Veta is told when she is asked from %s', async (path, told) => {
    const asked: VetaScreen[] = [];
    const client: VetaClient = {
      feed: 'SAMPLE',
      async *ask(_text, screen) {
        asked.push(screen);
        yield { type: 'done' };
      },
    };
    const shell = (
      <StationProvider vetaClient={client}>
        <ViewportShell />
      </StationProvider>
    );
    render(
      <MemoryRouter initialEntries={[path]}>
        <AppRouteTree gallery={() => null} shell={shell} />
      </MemoryRouter>,
    );
    openPage();
    fireEvent.change(input()!, { target: { value: 'What is this?' } });
    fireEvent.submit(document.getElementById('veta-page-form')!);
    await act(async () => undefined);
    expect(asked).toEqual([told]);
    expect(input()).toHaveFocus();
  });

  it('keeps the Workshop open with its camera, which Escape on the page does not stop', async () => {
    const track = { kind: 'video', readyState: 'live', stop: vi.fn() };
    const stream = { getTracks: () => [track], getVideoTracks: () => [track], getAudioTracks: () => [] };
    const release = vi.fn(async () => ({ released: true }));
    vi.stubGlobal('vetaosDesktop', { workshop: { capture: { arm: async () => ({ armed: true }), release } } });
    vi.stubGlobal('navigator', Object.create(navigator, { mediaDevices: { value: { getUserMedia: async () => stream } } }));
    try {
      start('/life');
      fireEvent.click(screen.getByTestId('workshop-pinned-project'));
      fireEvent.click(screen.getByTestId('workshop-view-live'));
      fireEvent.click(screen.getByRole('button', { name: /go live/i }));
      const video = await screen.findByLabelText<HTMLVideoElement>('Live camera preview');
      openPage();
      expect(screen.getByTestId('veta-camera-below')).toHaveTextContent('Camera on in Life');
      expect(video.closest('[data-v4-panel]')).toHaveAttribute('inert');
      press('Escape');
      expect(page()).toBeNull();
      expect(screen.getByLabelText('Live camera preview')).toBe(video);
      expect(video.srcObject).toBe(stream);
      expect(track.stop).not.toHaveBeenCalled();
      expect(release).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('says that a camera is still on in it', () => {
    vi.useFakeTimers();
    try {
      start('/life');
      const video = document.createElement('video');
      const track = { readyState: 'live' };
      Object.defineProperty(video, 'srcObject', { value: { getVideoTracks: () => [track] } });
      document.getElementById('panel-life')!.append(video);
      openPage();
      expect(screen.getByTestId('veta-camera-below')).toHaveTextContent('Camera on in Life');
      track.readyState = 'ended';
      act(() => void vi.advanceTimersByTime(1000));
      expect(screen.queryByTestId('veta-camera-below')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
