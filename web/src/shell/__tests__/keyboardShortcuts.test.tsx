import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';
import { readSound, setMuted } from '../../sound';

describe('Global keyboard shortcuts', () => {
  it('switches stations with Cmd+1..7', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { key: '2', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('school');

    fireEvent.keyDown(window, { key: '6', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('engine');

    fireEvent.keyDown(window, { key: '7', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('settings');
  });

  it('toggles Spotlight (Cmd+Space), Veta (Cmd+J), and Command Palette (Cmd+K)', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { code: 'Space', metaKey: true });
    expect(document.getElementById('veta-spotlight')).not.toHaveAttribute('hidden');

    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    expect(document.getElementById('veta-ai-drawer')).not.toHaveAttribute('hidden');

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.getElementById('command-palette')).toHaveAttribute('open');
  });

  it('rests every single key while a button in the Veta drawer has the focus', () => {
    render(
      <MemoryRouter initialEntries={['/school?ai=open']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const { muted } = readSound();
    const close = screen.getByTestId('athena-close');
    close.focus();
    for (const key of ['m', '1', ':', '?']) expect(fireEvent.keyDown(close, { key }), key).toBe(true);
    expect(readSound().muted).toBe(muted);
    expect(document.documentElement.dataset.domain).toBe('school');
    expect(document.getElementById('command-palette')).not.toHaveAttribute('open');
  });

  it('keeps the focus in the dialog when the command line changes to the keys', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.keyDown(window, { key: ':' });
    const dialog = document.getElementById('command-palette')!;
    const line = dialog.querySelector('input')!;
    fireEvent.change(line, { target: { value: 'help' } });
    fireEvent.keyDown(line, { key: 'Enter' });
    expect(dialog).toHaveAttribute('data-mode', 'keys');
    expect(dialog).toContainElement(document.activeElement as HTMLElement);
  });

  it('puts the focus on the new heading when the command line changes the section of a station', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const heading = screen.getByRole('heading', { level: 1, name: 'Life' });
    heading.tabIndex = -1;
    heading.focus();
    fireEvent.keyDown(window, { key: ':' });
    const line = document.querySelector('#command-palette input')!;
    fireEvent.change(line, { target: { value: 'go life goals' } });
    fireEvent.keyDown(line, { key: 'Enter' });
    expect(screen.getByRole('heading', { level: 1, name: 'Goals' })).toHaveFocus();
  });

  it('switches Engine tabs with bare 1..7 when not typing in an input', () => {
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { key: '2' });
    expect(document.getElementById('panel-plan')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '3' });
    expect(document.getElementById('panel-pipelines')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '7' });
    expect(document.getElementById('panel-system')).toBeInTheDocument();

    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: '1' });
    expect(document.getElementById('panel-system')).toBeInTheDocument();
    input.remove();
  });

  it('respects Escape layered priority: CommandPalette -> Spotlight -> Veta -> leaveEngine', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    // Enter Engine from School
    fireEvent.keyDown(window, { key: '6', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('engine');

    // Open all 3 overlays
    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    fireEvent.keyDown(window, { code: 'Space', metaKey: true });
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    // 1. Escape closes Command Palette
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.getElementById('command-palette')).not.toHaveAttribute('open');
    expect(document.getElementById('veta-spotlight')).not.toHaveAttribute('hidden');

    // 2. Escape closes Spotlight
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.getElementById('veta-spotlight')).toHaveAttribute('hidden');
    expect(document.getElementById('veta-ai-drawer')).not.toHaveAttribute('hidden');

    // 3. Escape closes Veta
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.getElementById('veta-ai-drawer')).toHaveAttribute('hidden');
    expect(document.documentElement.dataset.domain).toBe('engine');

    // 4. Escape exits Engine back to previousStation (School)
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).toBe('school');
  });

  it('switches from life to school on Ctrl+Alt+2 (matching legacy meta+1..7)', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.documentElement.dataset.domain).toBe('life');
    fireEvent.keyDown(window, { key: '2', ctrlKey: true, altKey: true });
    expect(document.documentElement.dataset.domain).toBe('school');
  });

  it('leaves engine to previousStation on Escape even when an input is focused', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { key: '6', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('engine');

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).toBe('school');
    input.remove();
  });

  it('closes the palette on one Escape without leaving Engine', () => {
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const input = document.getElementById('command-palette-input');
    expect(input).toBeTruthy();
    fireEvent.keyDown(input!, { key: 'Escape' });
    expect(document.getElementById('command-palette')).not.toHaveAttribute('open');
    expect(document.documentElement.dataset.domain).toBe('engine');
    expect(document.getElementById('panel-orbital')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).not.toBe('engine');
  });

  const start = (path: string) =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>,
    );
  const palette = () => document.getElementById('command-palette')!;
  const press = (key: string, target: Element | Window = window) => fireEvent.keyDown(target, { key });

  it('opens the command line with : and the keys of this screen with ?', () => {
    start('/engine/plan');
    press(':');
    expect(palette()).toHaveAttribute('data-mode', 'command');
    expect(screen.getByRole('combobox', { name: 'Command line' })).toHaveFocus();
    press('Escape');
    expect(palette()).not.toHaveAttribute('open');

    press('?');
    expect(screen.getByRole('region', { name: 'Engine · Plan' })).toHaveTextContent('Plan · you are here');
    expect(palette()).toHaveTextContent('Radial menu, not built yet');
    press('Escape');
    expect(document.documentElement.dataset.domain).toBe('engine');
  });

  it('opens the search again after the command line', () => {
    start('/life');
    press(':');
    press('Escape');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(palette()).toHaveAttribute('data-mode', 'search');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(palette()).not.toHaveAttribute('open');
  });

  it('changes the command line to the search with Cmd+K', () => {
    start('/life');
    press(':');
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    expect(palette()).toHaveAttribute('open');
    expect(palette()).toHaveAttribute('data-mode', 'search');
  });

  it('keeps every single key quiet while typing, with a modifier, and when the key is held', () => {
    start('/engine/map');
    const fields = ['input', 'textarea', 'select'].map((tag) => document.createElement(tag));
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    const modal = document.createElement('div');
    modal.setAttribute('aria-modal', 'true');
    for (const field of [...fields, editable, modal]) {
      document.body.appendChild(field);
      for (const key of [':', '?', 'n', '.', '2']) press(key, field);
      field.remove();
    }
    fireEvent.keyDown(window, { key: 'n', altKey: true });
    fireEvent.keyDown(window, { key: ':', repeat: true });
    expect(palette()).not.toHaveAttribute('open');
    expect(document.getElementById('command-notice')).toHaveAttribute('hidden');
    expect(document.getElementById('panel-orbital')).toBeInTheDocument();
  });

  it('does nothing yet for . and for a tab number that has no tab', () => {
    start('/engine/map');
    for (const key of ['.', '8', '9', '0']) expect(press(key)).toBe(true);
    expect(palette()).not.toHaveAttribute('open');
    expect(document.getElementById('panel-orbital')).toBeInTheDocument();
  });

  it('goes round the things that need the owner with n', async () => {
    start('/life');
    const visited: (string | undefined)[] = [];
    const notice = () => document.getElementById('command-notice')!;
    for (const place of ['1 of 3', '2 of 3', '3 of 3', '1 of 3']) {
      press('n');
      await waitFor(() => expect(notice()).toHaveTextContent(`Needs you, ${place}`));
      expect(notice()).toHaveTextContent('Sample data.');
      visited.push((document.activeElement as HTMLElement).dataset.testid);
    }
    expect(visited).toEqual([
      'request-row-example-1',
      'approval-task-demo-t06',
      'approval-task-demo-s02',
      'request-row-example-1',
    ]);
    expect(document.getElementById('panel-approval') ?? screen.getByTestId('g03-approval')).toBeInTheDocument();
  });

  it('closes the palette with Escape and leaves a panel under it open', async () => {
    start('/engine/plan');
    fireEvent.click(screen.getByTestId('diagnostics-button'));
    expect(screen.getByTestId('diagnostics-button')).toHaveAttribute('aria-expanded', 'true');
    press(':');
    press('Escape', document.getElementById('command-palette-input')!);
    expect(palette()).not.toHaveAttribute('open');
    expect(screen.getByTestId('diagnostics-button')).toHaveAttribute('aria-expanded', 'true');
    press('Escape', document.body);
    expect(screen.getByTestId('diagnostics-button')).toHaveAttribute('aria-expanded', 'false');
    expect(document.documentElement.dataset.domain).toBe('engine');
    await act(async () => {});
  });

  it('closes the drawer first while the owner is in it, and the panel first while the owner is on the page', async () => {
    start('/engine/plan');
    const diagnostics = screen.getByTestId('diagnostics-button');
    const drawer = document.getElementById('veta-ai-drawer');
    const openBoth = () => {
      fireEvent.click(diagnostics);
      fireEvent.keyDown(window, { key: 'j', ctrlKey: true });
    };
    openBoth();
    press('Escape', document.activeElement!);
    expect(drawer).toHaveAttribute('hidden');
    expect(diagnostics).toHaveAttribute('aria-expanded', 'true');
    press('Escape', document.body);
    expect(diagnostics).toHaveAttribute('aria-expanded', 'false');

    openBoth();
    diagnostics.focus();
    press('Escape', diagnostics);
    expect(diagnostics).toHaveAttribute('aria-expanded', 'false');
    expect(drawer).not.toHaveAttribute('hidden');
    await act(async () => {});
  });

  it('turns the sound off and on with m, says so, and never while typing', () => {
    start('/life');
    const notice = () => document.getElementById('device-notice')!;
    try {
      press('m');
      expect(readSound().muted).toBe(true);
      expect(notice()).toHaveTextContent('Sound is off.');
      press('m');
      expect(readSound().muted).toBe(false);
      expect(notice()).toHaveTextContent('Sound is on.');
      press(':');
      press('m', document.getElementById('command-palette-input')!);
      expect(readSound().muted).toBe(false);
    } finally {
      act(() => setMuted(false));
    }
  });

  it('gives the focus back when Ask Veta closes, and leaves it in the drawer after a question', () => {
    start('/engine/plan');
    const diagnostics = screen.getByTestId('diagnostics-button');
    const spotlight = document.getElementById('veta-spotlight-input') as HTMLInputElement;
    diagnostics.focus();
    fireEvent.keyDown(window, { code: 'Space', ctrlKey: true });
    expect(spotlight).toHaveFocus();
    press('Escape', spotlight);
    expect(diagnostics).toHaveFocus();
    fireEvent.keyDown(window, { code: 'Space', ctrlKey: true });
    fireEvent.change(spotlight, { target: { value: 'Hi' } });
    fireEvent.submit(document.getElementById('veta-spotlight-form')!);
    expect(document.getElementById('veta-ai-input')).toHaveFocus();
  });

  it('puts the focus on the heading of the new screen when the old one took it away', () => {
    start('/engine/plan');
    screen.getByTestId('diagnostics-button').focus();
    press('6');
    expect(screen.getByRole('heading', { level: 1, name: 'Fleet' })).toHaveFocus();
    // A focus that is still on the page is left where it is.
    const tab = screen.getByTestId('engine-tab-fleet');
    tab.focus();
    press('2');
    expect(tab).toHaveFocus();
  });

  it('puts the focus on the heading when the command line closes and its opener is gone', () => {
    start('/engine/plan');
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    press('?', opener);
    opener.remove();
    press('Escape', document.activeElement!);
    expect(screen.getByRole('heading', { level: 1, name: 'Plan' })).toHaveFocus();
  });

  it('stays on the screen when a panel already took the Escape', () => {
    start('/school');
    const panel = document.createElement('div');
    panel.addEventListener('keydown', (event) => event.preventDefault());
    document.body.appendChild(panel);
    press('Escape', panel);
    expect(document.documentElement.dataset.domain).toBe('school');
    panel.remove();
  });
});
