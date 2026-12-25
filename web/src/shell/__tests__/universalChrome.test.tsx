import { readFileSync } from 'node:fs';
import { fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';
import { STATIONS } from '../../data/shell';

const WORDS: Record<string, readonly string[]> = {
  life: ['today', 'week', 'goals'],
  school: ['board', 'calendar', 'courses'],
  fitness: ['summary', 'workouts', 'trends'],
  money: ['stocks', 'budget', 'paper'],
  knowledge: ['graph', 'outline', 'properties'],
  settings: ['general', 'appearance', 'harnesses', 'stations'],
};

describe('universal Engine chrome', () => {
  it('shows the rail and footer on every station and not the macOS chrome', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.getElementById('veta-menubar')).not.toBeInTheDocument();
    expect(document.getElementById('veta-dock')).not.toBeInTheDocument();
    expect(document.getElementById('prism-dock')).toBeInTheDocument();
    expect(document.getElementById('engine-statusbar')).toBeInTheDocument();
    expect(document.getElementById('veta-station-name')).toHaveTextContent('Life');
    expect(document.getElementById('command-palette-trigger')).toBeInTheDocument();
    expect(document.querySelector('[data-testid="menubar-athena"]')).toHaveAttribute(
      'aria-controls',
      'veta-ai-drawer',
    );
    expect(document.querySelector('[data-testid="menubar-search"]')).toHaveAttribute(
      'aria-controls',
      'command-palette',
    );
    for (const station of STATIONS) {
      expect(document.getElementById(`domain-btn-${station.id}`)).toHaveAttribute(
        'data-testid',
        `dock-${station.id}`,
      );
    }
  });

  it('switches station from each rail button', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    for (const station of STATIONS) {
      if (document.documentElement.dataset.domain === 'engine') {
        fireEvent.click(document.querySelector('[data-testid="engine-back"]')!);
      }
      fireEvent.click(document.querySelector(`[data-testid="dock-${station.id}"]`)!);
      expect(document.documentElement.dataset.domain).toBe(station.id);
      if (station.id === 'engine') {
        expect(document.getElementById('prism-dock')).toHaveAttribute('role', 'tablist');
      } else {
        expect(document.querySelector(`[data-testid="dock-${station.id}"]`)).toHaveAttribute(
          'aria-current',
          'page',
        );
      }
    }
  });

  it('reaches every old MenuBar station action from its window', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    for (const [station, words] of Object.entries(WORDS)) {
      fireEvent.click(document.querySelector(`[data-testid="dock-${station}"]`)!);
      for (const word of words) {
        const btn = document.querySelector(`[data-testid="menubar-word-${word}"]`);
        expect(btn).toBeTruthy();
        fireEvent.click(btn!);
        expect(btn).toHaveAttribute('aria-pressed', 'true');
      }
    }
  });

  it('opens Veta, Search, and the palette by click', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="menubar-athena"]')!);
    expect(document.getElementById('veta-ai-drawer')).not.toHaveAttribute('hidden');
    fireEvent.click(document.querySelector('[data-testid="menubar-search"]')!);
    expect(document.getElementById('command-palette')).toHaveAttribute('open');
    fireEvent.click(document.getElementById('command-palette-trigger')!);
    expect(document.getElementById('command-palette')).toHaveAttribute('open');
  });

  it('closes overlays on Escape before Back, and Back returns to the previous station', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="dock-engine"]')!);
    expect(document.documentElement.dataset.domain).toBe('engine');
    fireEvent.click(document.querySelector('[data-testid="menubar-athena"]')!);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.getElementById('veta-ai-drawer')).toHaveAttribute('hidden');
    expect(document.documentElement.dataset.domain).toBe('engine');
    fireEvent.click(document.querySelector('[data-testid="engine-back"]')!);
    expect(document.documentElement.dataset.domain).toBe('school');
  });

  it('names the assistant Veta everywhere visible and keeps its testids', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const footerBtn = document.querySelector('[data-testid="menubar-athena"]') as HTMLElement;
    expect(footerBtn).toHaveAccessibleName('Veta');
    fireEvent.click(footerBtn);
    expect(document.getElementById('veta-ai-drawer')).toHaveAccessibleName('Veta');
    expect(document.querySelector('[data-testid="athena-close"]')).toHaveAccessibleName(
      'Close Veta',
    );
    expect(document.body.textContent).not.toMatch(/Athena/);
    for (const el of document.querySelectorAll('[aria-label],[title],[placeholder],[alt]')) {
      for (const attr of ['aria-label', 'title', 'placeholder', 'alt']) {
        expect(el.getAttribute(attr) ?? '').not.toMatch(/Athena/);
      }
    }
  });

  it('keeps Engine sector tabs and roving keyboard beside Back', () => {
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const rail = document.getElementById('prism-dock')!;
    expect(rail).toHaveAttribute('role', 'tablist');
    expect(rail.contains(document.getElementById('engine-back'))).toBe(false);
    fireEvent.click(document.getElementById('tab-btn-overview')!);
    expect(document.getElementById('engine-statusbar')).toBeNull();
    fireEvent.keyDown(document.getElementById('tab-btn-overview')!, { key: 'ArrowDown' });
    expect(document.getElementById('panel-plan')).toBeInTheDocument();
    expect(document.querySelector('[data-testid="engine-tab-plan"]')).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});

describe('frame lines sit at the top, and nothing is fixed along the bottom', () => {
  const css = (rel: string) => readFileSync(`${process.cwd()}/src/${rel}`, 'utf8');
  const rule = (sheet: string, name: string) => new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`).exec(sheet)?.[1] ?? '';

  it('puts the status line of the stations at the top, one 24px line', () => {
    const bar = rule(css('shell/EngineChrome.module.css'), 'engineStatusbar');
    expect(bar).toMatch(/top:\s*0/);
    expect(bar).not.toMatch(/(^|[;\s])bottom:/);
    expect(bar).toMatch(/height:\s*var\(--shell-top\)/);
    expect(css('shell/ViewportShell.module.css')).toMatch(/--shell-top:\s*24px/);
  });

  it('lifts the Engine status line above the page heading, one 24px line', () => {
    const bar = rule(css('stations/engine/shared/EngineStatusBar.module.css'), 'bar');
    expect(bar).toMatch(/height:\s*24px/);
    // First in the markup too, so the Tab key follows the eye.
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const heading = document.querySelector('[data-testid="search-key"]')!;
    const line = document.querySelector('[data-testid="engine-workspace-bar"]')!;
    expect(line.compareDocumentPosition(heading)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('shows the key that opens the command palette on both kinds of heading', () => {
    const view = render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.getElementById('command-palette-trigger')).toHaveTextContent(/^(Cmd|Ctrl)\+K$/);
    view.unmount();
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.querySelector('[data-testid="search-key"]')).toHaveTextContent(/^Search (Cmd|Ctrl)\+K$/);
  });
});
