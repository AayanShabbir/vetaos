import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { StationProvider } from '../../../shell/useStation';
import { MoneyStation } from '../MoneyStation';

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
    expect(screen.getByTestId('money-stocks-source')).toHaveTextContent(
      'Alpaca paper (unverified) · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(/NVDA|AAPL|Long Bias|Paper trade/);
  });

  it('empty source renders the empty state and source label', () => {
    renderMoney('empty');
    expect(screen.getByTestId('money-stocks-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('money-stocks-state')).toHaveTextContent('Empty');
    expect(screen.getByTestId('money-stocks-source')).toHaveTextContent(
      'Alpaca paper (unverified) · Empty · as of —',
    );
  });

  it('switches Stocks, Budget, and Paper regions', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('menubar-word-budget'));
    expect(screen.getByTestId('money-budget-source')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menubar-word-paper'));
    expect(screen.getByTestId('money-paper-source')).toBeInTheDocument();
  });

  it('hygiene: no override flags, no raw colours, no unsafe DOM sinks or external URLs in Money files', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const cssFiles = ['MoneyStation.module.css'];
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
    const tsFiles = ['MoneyStation.tsx', 'index.ts'];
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
  });

  it('CSS regression guard: no --apple-font, no --apple-system-blue, no unintended border-radius', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    for (const cssFile of ['MoneyStation.module.css']) {
      const css = readFileSync(join(dir, cssFile), 'utf8');
      expect(css, cssFile).not.toMatch(/var\(--apple-font\)/);
      expect(css, cssFile).not.toMatch(/var\(--apple-system-blue\)/);
      expect(css, cssFile).not.toMatch(/#0a84ff/i);
      expect(css, cssFile).not.toMatch(/rgb\(\s*10\s*,\s*132\s*,\s*255/i);
      expect(css, cssFile).not.toMatch(/#[A-Za-z_-]/);
      expect(css, cssFile).not.toMatch(/expression\s*\(/);
      const nonZeroRadii = Array.from(css.matchAll(/border-radius:\s*([^;]+);/g))
        .map((m) => m[1]!.trim())
        .filter((val) => val !== '0' && val !== '4px' && val !== '50%');
      expect(nonZeroRadii, `${cssFile} unexpected border-radius`).toEqual([]);
    }
  });
});
