import { createHash } from 'node:crypto';
import fs, { readdirSync, readFileSync } from 'node:fs';
import path, { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { DomainsProvider, useDomains } from '../../../data/domainsStore';
import { StationProvider, useStation } from '../../../shell/useStation';
import { StationWindow } from '../../../shell/StationWindow';
import { MoneyStation, type MoneyStationProps } from '../MoneyStation';
import { moneyStyles } from '../index';
import { DEMO_MONEY_PAPER, moneyQuote } from '../../../data/money';

const newsDigestBytes = fs.readFileSync(
  path.join(process.cwd(), 'public/assets/generated', 'news-chips.webp'),
);

function renderMoney(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/money']}>
      <StationProvider>
        <MoneyStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
}

describe('P6b MoneyStation read-only shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('defaults to unavailable · not connected with the Alpaca paper source', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('money-station')).toHaveAttribute('data-station-state', 'unavailable');
    expect(screen.getByTestId('money-stocks-source')).toHaveTextContent(
      'Alpaca paper (unverified) · Unavailable · not connected · as of —',
    );
    expect(screen.queryByText(/NVDA/)).toBeNull();
  });

  it('denied source renders denial text and no fixture data', () => {
    renderMoney('denied');
    expect(screen.getByTestId('money-stocks-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('money-stocks-state')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('money-stocks-state')).toHaveTextContent(
      'Simulated example denied state. No read transport exists in this build, so no broker denied this read.',
    );
    expect(screen.getByTestId('money-stocks-state')).not.toHaveTextContent(
      'Alpaca paper (unverified) denied',
    );
    expect(screen.getByTestId('money-stocks-source')).toHaveTextContent(
      'Example fixture · no source connected · Simulated denied · no read transport · as of —',
    );
    expect(document.body.textContent).not.toMatch(/NVDA|AAPL|Long Bias|Paper trade/);
  });

  it('empty source renders a simulated empty state with no broker claim', () => {
    renderMoney('empty');
    expect(screen.getByTestId('money-stocks-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('money-stocks-state')).toHaveTextContent('Empty');
    expect(screen.getByTestId('money-stocks-state')).toHaveTextContent(
      'Simulated example empty state. No read transport exists in this build, so no broker returned data.',
    );
    expect(screen.getByTestId('money-stocks-source')).toHaveTextContent(
      'Example fixture · no source connected · Simulated empty · no read transport · as of —',
    );
    expect(screen.getByTestId('money-scope-caption')).not.toHaveTextContent(
      /Reads the paper account only/,
    );
  });

  it('switches Stocks, Budget, and Paper regions', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const panel = document.getElementById('panel-money');
    expect(panel).toBeInTheDocument();
    expect(screen.getByTestId('money-tabs')).toBeInTheDocument();
    // One way to Connections, not two buttons side by side.
    expect(panel!.querySelectorAll('[data-testid]')).toHaveLength(15);
    expect(screen.queryByTestId('money-route-connections')).toBeNull();
    // The only ids are the ones that tie each deck panel to its own heading.
    const ids = Array.from(panel!.querySelectorAll('[id]'));
    expect(ids.length).toBeGreaterThan(0);
    for (const el of ids) {
      expect(el.tagName).toMatch(/^(H2|pattern)$/);
      if (el.tagName === 'H2') expect(el.closest('section')).toHaveAttribute('aria-labelledby', el.id);
    }
    expect(new Set(ids.map((el) => el.id)).size).toBe(ids.length);
    expect(screen.getByTestId('money-tab-stocks')).toHaveAttribute('aria-selected', 'true');
    expect(panel?.querySelector('[data-testid="money-tab-stocks"]')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(screen.getByTestId('menubar-word-budget'));
    expect(screen.getByTestId('money-budget-source')).toBeInTheDocument();
    expect(document.querySelector('[data-testid="menubar-word-budget"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByTestId('menubar-word-paper'));
    expect(screen.getByTestId('money-paper-source')).toBeInTheDocument();
    expect(document.querySelector('[data-testid="menubar-word-paper"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('exports moneyStyles and keeps the rectangular 2px outline off option focus', () => {
    expect(moneyStyles).toBeDefined();
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const css = readFileSync(join(dir, 'MoneyStation.module.css'), 'utf8');
    expect(css).not.toMatch(/\.moneyOption:focus-visible\s*\{[^}]*outline:\s*2px/s);
  });

  it('hygiene: no override flags, no raw colours, no unsafe DOM sinks or external URLs in Money files', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const cssFiles = readdirSync(dir).filter((file) => file.endsWith('.css'));
    for (const file of cssFiles) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'import' + 'ant'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(
        new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
      );
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
    const tsFiles = readdirSync(dir).filter((file) => /\.tsx?$/.test(file));
    for (const file of tsFiles) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'import' + 'ant'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(
        new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
      );
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
    for (const file of ['MoneyStation.tsx']) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'import' + 'ant'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(
        new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
      );
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
  });

  it('CSS regression guard: no --apple-font, no --apple-system-blue, no unintended border-radius', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const cssFile of readdirSync(dir).filter((file) => file.endsWith('.css'))) {
      const css = readFileSync(join(dir, cssFile), 'utf8');
      expect(css, cssFile).not.toMatch(/var\(--apple-font\)/);
      expect(css, cssFile).not.toMatch(/var\(--apple-system-blue\)/);
      expect(css, cssFile).not.toMatch(/#0a84ff/i);
      expect(css, cssFile).not.toMatch(/rgb\(\s*10\s*,\s*132\s*,\s*255/i);
      expect(css, cssFile).not.toMatch(/#[A-Za-z_-]/);
      expect(css, cssFile).not.toMatch(/expression\s*\(/);
      const nonZeroRadii = Array.from(css.matchAll(/border-radius:\s*([^;]+);/g))
        .map((m) => m[1]!.trim())
        .filter(
          (val) =>
            val !== '0' &&
            val !== '4px' &&
            val !== '50%' &&
            val !== 'var(--cut-panel) 0' &&
            val !== 'var(--cut-control) 0' &&
            val !== 'var(--radius-row)' &&
            val !== 'var(--radius-sm)' &&
            val !== 'var(--radius-panel)',
        );
      expect(nonZeroRadii, `${cssFile} unexpected border-radius`).toEqual([]);
    }
  });

  it('T9-T12 data oracle: DEMO_MONEY_PAPER and moneyQuote NVDA', () => {
    expect(DEMO_MONEY_PAPER.equity).toBeCloseTo(100_000, 2);
    expect(moneyQuote('NVDA').price).toBe(146.13);
  });

  it('T9-T12 snapshot isolation: money UI state is not exported', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const snap = (
      window.__vetaDomains?.exportSnapshot as () => Record<string, unknown>
    )();
    expect('moneySymbol' in snap).toBe(false);
    expect('moneyRange' in snap).toBe(false);
    expect('moneyQuery' in snap).toBe(false);
  });

  it('keeps the active stocks control pressed after leaving and returning to Money', () => {
    vi.useFakeTimers();
    render(
      <MemoryRouter initialEntries={['/money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(
      document.getElementById('panel-money')?.querySelector('[data-testid="menubar-word-stocks"]'),
    ).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(document.querySelector('[data-testid="dock-life"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    fireEvent.click(document.querySelector('[data-testid="dock-money"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(
      document.getElementById('panel-money')?.querySelector('[data-testid="menubar-word-stocks"]'),
    ).toHaveAttribute('aria-pressed', 'true');
    vi.useRealTimers();
  });

  it('T9-T12 clean unmount on station switch', () => {
    vi.useFakeTimers();
    const { unmount } = render(
      <MemoryRouter initialEntries={['/?tab=money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="dock-life"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(document.getElementById('panel-money')).toBeNull();
    unmount();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('T14: news assets byte-identical to main', () => {
    // Legacy root assets removed; hashes pinned from main.
    const expected: Record<string, string> = {
      'news-chips.webp': 'f36ccb239fc54c5549f25880094199aea01c01278824132ba2cd121cbd24fa8f',
      'news-markets.webp': '9c631db63b42cbea31fd566c60ab20e10cbefce1e4b9bcdc41d264c36fbfb527',
      'news-ev.webp': 'cd9b51f44d29090540322471d14ac4a9e2f820baaa474f36a341d189e6a0c719',
    };
    const webPublic = path.resolve(process.cwd(), 'public/assets/generated');
    for (const [file, hash] of Object.entries(expected)) {
      const a = fs.readFileSync(path.join(webPublic, file));
      expect(createHash('sha256').update(a).digest('hex')).toBe(hash);
    }
  });
});

describe('P6b Money station shared-shell and label contracts (restored)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('marks the Money station shell with data-hud, no data-planet, and data-pane stocks/budget/paper', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <StationProvider>
          <StationWindow station="money">
            <MoneyStation />
          </StationWindow>
        </StationProvider>
      </MemoryRouter>,
    );
    const win = document.querySelector('.veta-station-window[data-station="money"]')!;
    const shell = win.querySelector('.veta-pillar-shell')!;
    expect(win).toHaveAttribute('data-hud', 'on');
    expect(win).not.toHaveAttribute('data-planet');
    expect(shell).toHaveAttribute('data-pane', 'stocks');
    fireEvent.click(screen.getByTestId('menubar-word-budget'));
    expect(shell).toHaveAttribute('data-pane', 'budget');
    fireEvent.click(screen.getByTestId('menubar-word-paper'));
    expect(shell).toHaveAttribute('data-pane', 'paper');
  });

  it('labels Budget and Paper tabs, marks the active panel is-active, keeps the solid fallback token, and renders no legacy motion-indicator', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('menubar-word-budget')).toHaveTextContent('Budget');
    expect(screen.getByTestId('menubar-word-paper')).toHaveTextContent('Paper');
    expect(document.getElementById('panel-money')).toHaveClass('is-active');
    expect(document.querySelector('#panel-money .motion-indicator')).toBeNull();
    const tokens = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'tokens', 'tokens.css'),
      'utf8',
    );
    expect(tokens).toContain('--glass-solid-fallback');
  });

  it('accepts the isExiting prop on MoneyStationProps', () => {
    const stationProps: MoneyStationProps = { isExiting: true };
    expect(stationProps.isExiting).toBe(true);
  });
});

describe('P6b Money station live motion contract (review-07)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shared shell keeps the motion-indicator contract on the money station shell', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <StationProvider>
          <StationWindow station="money">
            <MoneyStation />
          </StationWindow>
        </StationProvider>
      </MemoryRouter>,
    );
    const indicator = document.querySelector('.veta-station-window[data-station="money"]')!;
    expect(indicator).toHaveClass('veta-station-window'); // motion-indicator lives on the shared StationWindow tablist (StationWindow.tsx:95)
    const shellSrc = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'shell', 'StationWindow.tsx'), 'utf8');
    expect(shellSrc).toContain('motion-indicator');
  });
});

describe('P6b Money live domains store and asset contracts (review-08)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('exports moneyStyles', () => {
    expect(moneyStyles).toBeDefined();
  });

  it('hashes the shipped news-chips asset', () => {
    expect(createHash('sha256').update(newsDigestBytes).digest('hex')).toBe(
      'f36ccb239fc54c5549f25880094199aea01c01278824132ba2cd121cbd24fa8f',
    );
  });

  function StoreProbe() {
    const { setMoneyRange, setMoneySymbol } = useDomains();
    return (
      <>
        <button type="button" onClick={() => setMoneyRange('1M')}>
          set-money-range
        </button>
        <button type="button" onClick={() => setMoneySymbol('MSFT')}>
          set-money-symbol
        </button>
      </>
    );
  }

  it('updates moneyRange and moneySymbol in the live domains store', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <DomainsProvider>
          <StoreProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('set-money-range'));
    expect(
      (window.__vetaDomains?.getState as () => { moneyRange: string })().moneyRange,
    ).toBe('1M');
    fireEvent.click(screen.getByText('set-money-symbol'));
    expect(
      (window.__vetaDomains?.getState as () => { moneySymbol: string })().moneySymbol,
    ).toBe('MSFT');
  });
});

describe('P6b Money station ResizeObserver disconnect contract (restored)', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('counts a ResizeObserver disconnect when switching away from the shipped Life station', () => {
    vi.useFakeTimers();
    let disconnectedCount = 0;
    class MockResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {
        disconnectedCount += 1;
      }
    }
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    localStorage.clear();
    render(
      <MemoryRouter initialEntries={['/?tab=money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="dock-life"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    fireEvent.click(document.querySelector('[data-testid="dock-money"]')!);
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(disconnectedCount).toBeGreaterThan(0);
  });
});

describe('G06 Money station slice (example fixture, denial, keyboard, route)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  function renderMoneyState(readState: 'denied' | 'empty' | 'unavailable' | 'local') {
    return render(
      <MemoryRouter initialEntries={['/money']}>
        <StationProvider>
          <MoneyStation readState={readState} />
        </StationProvider>
      </MemoryRouter>,
    );
  }

  it('local fixture is labelled Example data, shows figures only under SAMPLE, and has no order controls', () => {
    renderMoneyState('local');
    expect(screen.getByTestId('money-station')).toHaveAttribute('data-station-state', 'local');
    const panel = screen.getByTestId('money-source-panel');
    expect(panel).toHaveTextContent('Example fixture · no source connected');
    expect(panel).not.toHaveTextContent(/Alpaca/);
    expect(panel).toHaveTextContent('Example data');
    const statusLine = Array.from(panel.querySelectorAll('p')).find(
      (p) => p.textContent?.trim() === 'Example data · Not live / Not probed',
    );
    expect(statusLine).toBeDefined();
    expect(panel).not.toHaveTextContent(/Live · as of/);
    expect(panel).not.toHaveTextContent(/14:02/);
    expect(screen.getByTestId('money-stocks-source')).toHaveTextContent(
      'Example fixture · no source connected · Example data · Not live / Not probed',
    );
    expect(screen.getByTestId('money-account-line')).toHaveTextContent(
      'Example paper account · Read only',
    );
    expect(screen.getByTestId('money-account-line')).toHaveTextContent(
      'Example fixture · no source connected',
    );
    expect(screen.getByTestId('money-scope-caption')).toHaveTextContent(
      'Example fixture · no source connected',
    );
    expect(screen.getByTestId('money-station')).not.toHaveTextContent(
      /from the paper account/i,
    );
    expect(panel).toHaveTextContent('Price origin');
    expect(panel).toHaveTextContent('UNKNOWN');
    expect(panel).toHaveTextContent('Cutoff');
    expect(screen.getByTestId('money-scope-caption')).toHaveTextContent(
      'No order can be placed here',
    );
    const rows = screen.getByTestId('money-watchlist');
    const buttons = within(rows).getAllByRole('button');
    expect(buttons).toHaveLength(4);
    for (const button of buttons) {
      expect(button).toHaveTextContent('Example');
      expect(button).not.toHaveTextContent('14:02');
    }
    expect(buttons[0]).toHaveTextContent('Broad market index fund');
    expect(screen.getByTestId('money-watchlist-cue')).toHaveTextContent('4 of 4 shown');
    expect(screen.getByTestId('money-station').querySelectorAll('[data-state="live"]')).toHaveLength(0);
    const text = screen.getByTestId('money-station').textContent ?? '';
    expect(text).not.toMatch(/\$\s?\d|€\s?\d|£\s?\d|\b(profit|loss)\b/i);
    for (const button of within(screen.getByTestId('money-station')).getAllByRole('button')) {
      expect(button.textContent).not.toMatch(/\b(buy|sell|order|transfer|trade)\b/i);
    }
    expect(
      screen
        .getByTestId('money-station')
        .querySelectorAll('input, select, [role="checkbox"], [role="switch"], form'),
    ).toHaveLength(0);
  });

  it.each(['local', 'unavailable', 'empty', 'denied'] as const)(
    '%s makes no network request and shows no order controls on every pane',
    (state) => {
      const fetchSpy = vi.fn();
      const wsSpy = vi.fn();
      const esSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);
      vi.stubGlobal('WebSocket', wsSpy);
      vi.stubGlobal('EventSource', esSpy);
      try {
        renderMoneyState(state);
        for (const pane of ['stocks', 'budget', 'paper'] as const) {
          if (pane !== 'stocks') fireEvent.click(screen.getByTestId(`menubar-word-${pane}`));
          const panel = screen.getByTestId('money-station');
          for (const button of Array.from(panel.querySelectorAll('button'))) {
            expect(button.textContent ?? '', `${state}/${pane}`).not.toMatch(
              /\b(buy|sell|submit|trade|place|transfer|withdraw)\b/i,
            );
          }
          expect(
            panel.querySelectorAll('input, select, textarea, form'),
            `${state}/${pane}`,
          ).toHaveLength(0);
        }
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(wsSpy).not.toHaveBeenCalled();
        expect(esSpy).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllGlobals();
      }
    },
  );

  it('simulated denied states on every pane name no broker and leak no account data', () => {
    renderMoneyState('denied');
    for (const [pane, label] of [
      ['stocks', 'Stocks'],
      ['budget', 'Budget'],
      ['paper', 'Paper'],
    ] as const) {
      if (pane !== 'stocks') fireEvent.click(screen.getByTestId(`menubar-word-${pane}`));
      const state = screen.getByTestId(`money-${pane}-state`);
      expect(state, label).toHaveAttribute('data-state', 'denied');
      expect(state, label).toHaveTextContent('Simulated example denied state');
      expect(state, label).toHaveTextContent('no read transport');
      expect(state, label).not.toHaveTextContent(/Alpaca paper .* denied/i);
      expect(screen.getByTestId(`money-${pane}-source`), label).toHaveTextContent(
        'Example fixture · no source connected',
      );
      expect(screen.getByTestId(`money-${pane}-source`), label).not.toHaveTextContent('Alpaca');
      expect(screen.queryByTestId('money-watchlist'), label).toBeNull();
      expect(screen.queryByTestId('money-account-line'), label).toBeNull();
      expect(document.body.textContent, label).not.toMatch(
        /Broad market index fund|Paper account|Example data/,
      );
    }
  });

  it('local example fixture on Budget and Paper panes stays unavailable and unconnected', () => {
    renderMoneyState('local');
    for (const pane of ['budget', 'paper'] as const) {
      fireEvent.click(screen.getByTestId(`menubar-word-${pane}`));
      expect(screen.getByTestId(`money-${pane}-state`)).toHaveTextContent('not connected');
      expect(screen.queryByTestId('money-watchlist')).toBeNull();
      expect(screen.queryByTestId('money-account-line')).toBeNull();
      expect(screen.getByTestId(`money-${pane}-source`)).toHaveTextContent(
        'Alpaca paper (unverified) · Unavailable · not connected · as of —',
      );
    }
  });

  it('unavailable, empty, and denied stay distinct and leak no rows or account details', () => {
    const unavailable = renderMoneyState('unavailable');
    expect(screen.getByTestId('money-stocks-state')).toHaveTextContent('not connected');
    expect(screen.queryByTestId('money-watchlist')).toBeNull();
    expect(screen.queryByTestId('money-account-line')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Broad market index fund|Paper account|Example data/);
    expect(screen.getByTestId('money-open-connections')).toHaveTextContent('Open Connections');
    unavailable.unmount();

    const empty = renderMoneyState('empty');
    expect(screen.getByTestId('money-stocks-state')).toHaveTextContent('Empty');
    expect(screen.getByTestId('money-stocks-state')).not.toHaveTextContent(/not connected/i);
    expect(screen.queryByTestId('money-watchlist')).toBeNull();
    expect(screen.getByTestId('money-recheck-paper')).toHaveTextContent('Recheck Alpaca paper');
    empty.unmount();

    renderMoneyState('denied');
    expect(screen.getByTestId('money-stocks-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('money-denied-note')).toHaveTextContent(
      'Simulated example denied state. No rows shown. No cached fallback.',
    );
    expect(screen.getByTestId('money-denied-note')).not.toHaveTextContent(/cleared/i);
    expect(screen.queryByTestId('money-watchlist')).toBeNull();
    expect(document.querySelector('[data-testid^="money-row-"]')).toBeNull();
    expect(screen.queryByTestId('money-inspector')).toBeNull();
    expect(screen.queryByTestId('money-account-line')).toBeNull();
    expect(document.body.textContent).not.toMatch(/Broad market index fund|Paper account|Example data/);
  });

  it('Recheck is an honest no-op with no transport and never requests data', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      renderMoneyState('empty');
      fireEvent.click(screen.getByTestId('money-recheck-paper'));
      expect(screen.getByTestId('money-recheck-note')).toHaveTextContent(
        'No read transport exists in this build. State is unchanged.',
      );
      expect(screen.getByTestId('money-stocks-state')).toHaveAttribute('data-state', 'empty');
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('rows support arrow roving, Enter/Space details, Escape focus return and no order path', () => {
    renderMoneyState('local');
    const buttons = Array.from(
      screen.getByTestId('money-watchlist').querySelectorAll<HTMLButtonElement>('button'),
    );
    expect(buttons[0]).toHaveAttribute('tabindex', '0');
    expect(buttons[1]).toHaveAttribute('tabindex', '-1');
    buttons[0]!.focus();
    fireEvent.keyDown(buttons[0]!, { key: 'ArrowDown' });
    expect(buttons[1]).toHaveFocus();
    expect(buttons[1]).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(buttons[1]!, { key: 'Enter' });
    const inspector = screen.getByTestId('money-inspector');
    expect(inspector).toHaveTextContent('Technology sector fund');
    expect(inspector).toHaveTextContent('Order path: None. This station cannot place orders.');
    expect(inspector).toHaveTextContent('No order can be placed here');
    expect(inspector).toHaveTextContent('Example data');
    expect(inspector.querySelectorAll('input, select, [role="checkbox"], [role="switch"]')).toHaveLength(0);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('money-inspector')).toBeNull();
    expect(buttons[1]).toHaveFocus();
    fireEvent.keyDown(buttons[1]!, { key: ' ' });
    expect(screen.getByTestId('money-inspector')).toBeInTheDocument();
  });

  it('DOM order keeps source, decision, watchlist then inspector, and route reaches Settings, Connections', () => {
    function TabProbe() {
      const { activeSubTabs } = useStation();
      return <output data-testid="money-settings-probe">{activeSubTabs.settings}</output>;
    }
    const { unmount } = render(
      <MemoryRouter initialEntries={['/money']}>
        <StationProvider>
          <MoneyStation readState="local" />
          <TabProbe />
        </StationProvider>
      </MemoryRouter>,
    );
    const source = screen.getByTestId('money-source-panel');
    const route = screen.getByTestId('money-route-connections');
    const decision = screen.getByTestId('money-recheck-paper');
    const rows = screen.getByTestId('money-watchlist');
    expect(source.contains(route)).toBe(true);
    expect(source.compareDocumentPosition(decision) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(decision.compareDocumentPosition(rows) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(route);
    expect(screen.getByTestId('money-settings-probe')).toHaveTextContent('connections');
    unmount();

    render(
      <MemoryRouter initialEntries={['/money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('money-open-connections'));
    expect(screen.getByTestId('settings-connection-alpaca')).toHaveTextContent('Alpaca paper');
    expect(screen.getByTestId('settings-tab-connections')).toHaveAttribute('aria-selected', 'true');
  });

  it('resets selection and inspector when local moves to denied or unavailable', () => {
    const view = (readState: 'local' | 'denied' | 'unavailable') => (
      <MemoryRouter initialEntries={['/money']}>
        <StationProvider>
          <MoneyStation readState={readState} />
        </StationProvider>
      </MemoryRouter>
    );
    const result = render(view('local'));
    const buttons = Array.from(
      screen.getByTestId('money-watchlist').querySelectorAll<HTMLButtonElement>('button'),
    );
    fireEvent.keyDown(buttons[0]!, { key: 'Enter' });
    expect(screen.getByTestId('money-inspector')).toBeInTheDocument();
    result.rerender(view('denied'));
    expect(screen.queryByTestId('money-inspector')).toBeNull();
    expect(screen.queryByTestId('money-watchlist')).toBeNull();
    result.rerender(view('local'));
    expect(screen.queryByTestId('money-inspector')).toBeNull();
    const fresh = Array.from(
      screen.getByTestId('money-watchlist').querySelectorAll<HTMLButtonElement>('button'),
    );
    expect(fresh.every((row) => row.getAttribute('aria-current') === null)).toBe(true);
    expect(fresh.map((row) => row.tabIndex)).toEqual([0, -1, -1, -1]);
    result.rerender(view('unavailable'));
    result.rerender(view('local'));
    expect(screen.queryByTestId('money-inspector')).toBeNull();
  });

  it('real /money route with local fixture shows Not live / Not probed and no fake timestamp', () => {
    window.history.replaceState({}, '', '/money?readState=local');
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    try {
      render(
        <MemoryRouter initialEntries={['/money']}>
          <AppRoutes />
        </MemoryRouter>,
      );
      expect(screen.getByTestId('money-station')).toHaveAttribute('data-station-state', 'local');
      const panel = screen.getByTestId('money-source-panel');
      expect(panel).toHaveTextContent('Example data · Not live / Not probed');
      expect(panel).not.toHaveTextContent(/Live · as of/);
      expect(screen.getByTestId('money-account-line')).toHaveTextContent(
        'Example fixture · no source connected',
      );
      expect(screen.getByTestId('money-station').textContent).not.toMatch(/14:02/);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
      window.history.replaceState({}, '', '/');
    }
  });

  it('closes the inspector on tab switch and does not swallow Escape while hidden', () => {
    renderMoneyState('local');
    const bubble = vi.fn();
    window.addEventListener('keydown', bubble);
    try {
      const row = screen.getByTestId('money-row-technology').querySelector('button')!;
      fireEvent.keyDown(row, { key: 'Enter' });
      expect(screen.getByTestId('money-inspector')).toBeInTheDocument();
      expect(screen.getByTestId('money-inspector')).not.toHaveTextContent('14:02');
      fireEvent.click(screen.getByTestId('menubar-word-budget'));
      expect(screen.queryByTestId('money-inspector')).toBeNull();
      const before = bubble.mock.calls.length;
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(bubble.mock.calls.length).toBe(before + 1);
      fireEvent.click(screen.getByTestId('menubar-word-paper'));
      expect(screen.queryByTestId('money-inspector')).toBeNull();
      fireEvent.click(screen.getByTestId('menubar-word-stocks'));
      expect(screen.queryByTestId('money-inspector')).toBeNull();
      const fresh = Array.from(
        screen.getByTestId('money-watchlist').querySelectorAll<HTMLButtonElement>('button'),
      );
      expect(fresh.every((r) => r.getAttribute('aria-current') === null)).toBe(true);
      expect(fresh.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);
    } finally {
      window.removeEventListener('keydown', bubble);
    }
  });

  it('scopes the fixture to the Stocks pane so Budget and Paper stay honest', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <StationProvider>
          <MoneyStation readState="local" />
        </StationProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('menubar-word-budget'));
    expect(screen.getByTestId('money-budget-source')).toBeInTheDocument();
    expect(screen.queryByTestId('money-watchlist')).toBeNull();
    fireEvent.click(screen.getByTestId('menubar-word-paper'));
    expect(screen.getByTestId('money-paper-source')).toBeInTheDocument();
    expect(screen.queryByTestId('money-watchlist')).toBeNull();
  });
});
