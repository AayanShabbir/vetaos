import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../actions/namedActions';
import { AppRoutes } from '../../App';
import { useStation } from '../useStation';
import { AppRouteTree } from '../../routes';

const start = async (path: string) => {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
  // The example requests answer a moment later.
  await act(async () => {});
  return view;
};
const press = (key: string, init = {}) => fireEvent.keyDown(document.activeElement ?? window, { key, ...init });
const palette = () => document.getElementById('command-palette')!;

beforeEach(() => {
  localStorage.clear();
  // jsdom has no canvas and says so at each call.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
});
afterEach(() => vi.restoreAllMocks());

describe.each([
  ['/brief', 'brief', 'Brief', 'b'],
  ['/inbox', 'inbox', 'Inbox', 'i'],
])('%s', (path, id, label, key) => {
  it('is a place of its own', async () => {
    await start(path);
    expect(document.documentElement.dataset.domain).toBe(id);
    expect(document.querySelectorAll('[data-v4-panel]')).toHaveLength(1);
    expect(document.getElementById('panel-life')).toBeNull();
    expect(screen.getByRole('heading', { level: 1, name: new RegExp(`^${label}`) })).toBeInTheDocument();
    expect(document.getElementById('veta-station-name')).toHaveTextContent(label);
    expect(screen.getByTestId(`dock-${id}`)).toHaveAttribute('aria-current', 'page');
  });

  it('opens from the dock and by its key, and Escape goes back', async () => {
    await start('/school');
    fireEvent.click(screen.getByTestId(`dock-${id}`));
    await act(async () => {});
    expect(document.documentElement.dataset.domain).toBe(id);
    (document.activeElement as HTMLElement | null)?.blur();
    press('Escape');
    expect(document.documentElement.dataset.domain).not.toBe(id);
    (document.activeElement as HTMLElement | null)?.blur();
    press(key);
    await act(async () => {});
    expect(document.documentElement.dataset.domain).toBe(id);
  });

  it('is in the command line and in the key list', async () => {
    await start('/life');
    press(':');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: `go ${id}` } });
    expect(palette()).toHaveTextContent(`Goes to ${label}.`);
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    await act(async () => {});
    expect(document.documentElement.dataset.domain).toBe(id);
    (document.activeElement as HTMLElement | null)?.blur();
    press('?');
    expect(screen.getByTestId('key-sheet')).toHaveTextContent(`Go to ${label}`);
    expect(screen.getByTestId('key-sheet')).toHaveTextContent('Turn the sound off or on');
  });
});

describe('Brief and Inbox in the frame', () => {
  it('stand first and second in the dock, and the numbers stay with the old stations', async () => {
    await start('/school');
    const dock = [...document.querySelectorAll('#prism-dock [data-veta-domain]')].map((item) => item.getAttribute('data-veta-domain'));
    expect(dock.slice(0, 3)).toEqual(['brief', 'inbox', 'life']);
    press('1', { ctrlKey: true });
    expect(document.documentElement.dataset.domain).toBe('life');
  });

  it('take Brief from its old address of the Inbox to the real one', () => {
    let open: (path: string) => void = () => {};
    function Shell() {
      const station = useStation();
      open = station.openPlace;
      return <p>{station.activeDomain}</p>;
    }
    render(
      <MemoryRouter initialEntries={['/brief']}>
        <AppRouteTree gallery={() => null} shell={<Shell />} />
      </MemoryRouter>,
    );
    act(() => open('/lab/inbox'));
    expect(screen.getByText('inbox')).toBeInTheDocument();
  });
});

describe('the GitHub tab', () => {
  it('has the page heading of the other Engine tabs', async () => {
    await start('/engine/github');
    const heading = screen.getByTestId('page-heading');
    expect(heading.querySelector('h1 svg')).not.toBeNull();
    expect(heading.querySelectorAll('[data-testid="search-key"]')).toHaveLength(1);
    act(() => void pressAction('page.diagnostics'));
    expect(heading.querySelectorAll('[data-testid="status-ledger"]')).toHaveLength(1);
  });

  it('is no second heading on the other tabs', async () => {
    await start('/engine/fleet');
    expect(screen.getAllByTestId('search-key')).toHaveLength(1);
    expect(screen.getAllByTestId('status-ledger')).toHaveLength(1);
    expect(listActions()).toContain('page.diagnostics');
  });
});

describe('the workspace sheet', () => {
  it('opens by "go workspace" and gives the focus back to the Workspace button', async () => {
    await start('/engine/map');
    screen.getByTestId('earth-open-workspace').focus();
    press(':');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'go workspace' } });
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    await screen.findByTestId('engine-workspace-panel');
    press(':');
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'go workspace' } });
    expect(palette()).toHaveTextContent('The workspace sheet is already open.');
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
    expect(palette()).toHaveAttribute('open');
    act(() => void pressAction('shell.search'));
    fireEvent.click(document.getElementById('command-palette-close')!);
    fireEvent.click(screen.getByTestId('workspace-back-to-earth'));
    await vi.waitFor(() => expect(screen.getByTestId('earth-open-workspace')).toHaveFocus());
  });

  it('stops the flow behind it', () => {
    const css = readFileSync(`${process.cwd()}/src/stations/engine/map/EngineMapView.module.css`, 'utf8');
    expect(css).toMatch(/\.map\[data-workspace\] \.flows > span \{\s*animation-play-state: paused;/);
  });
});
