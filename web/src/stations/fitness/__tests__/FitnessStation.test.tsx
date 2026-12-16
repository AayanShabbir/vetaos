import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { StationProvider } from '../../../shell/useStation';
import { FitnessStation } from '../FitnessStation';

function renderFitness(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/fitness']}>
      <StationProvider>
        <FitnessStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
}

describe('P6b FitnessStation read-only shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('defaults to unavailable · not connected with the Hevy / MyFitnessPal / Fitdays source', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('fitness-station')).toHaveAttribute('data-station-state', 'unavailable');
    expect(screen.getByTestId('fitness-summary-source')).toHaveTextContent(
      'Hevy / MyFitnessPal / Fitdays · Unavailable · not connected · as of —',
    );
    expect(screen.queryByText(/Move 420|Exercise 24/)).toBeNull();
  });

  it('denied source renders denial text and no fixture data', () => {
    renderFitness('denied');
    expect(screen.getByTestId('fitness-summary-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('fitness-summary-state')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('fitness-summary-source')).toHaveTextContent(
      'Hevy / MyFitnessPal / Fitdays · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(/Move 420|Exercise 24|Stand 9|420\/600|Protein/);
  });

  it('empty source renders the empty state and source label', () => {
    renderFitness('empty');
    expect(screen.getByTestId('fitness-summary-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('fitness-summary-state')).toHaveTextContent('Empty');
    expect(screen.getByTestId('fitness-summary-source')).toHaveTextContent(
      'Hevy / MyFitnessPal / Fitdays · Empty · as of —',
    );
  });

  it('switches Summary, Workouts, and Trends regions', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('menubar-word-workouts'));
    expect(screen.getByTestId('fitness-workouts-source')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menubar-word-trends'));
    expect(screen.getByTestId('fitness-trends-source')).toBeInTheDocument();
  });

  it('CSS guards: no override flags, no raw colour, no --apple-font, no --apple-system-blue, 0/50% radii only, reduced-motion blocks present', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const stationCss = readFileSync(join(dir, 'FitnessStation.module.css'), 'utf8');
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(new RegExp('!' + 'import' + 'ant'));
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/\brgba?\(|\bhsla?\(/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(
      new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
    );
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/var\(--apple-font\)/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/var\(--apple-system-blue\)/);
    expect(stationCss, 'FitnessStation.module.css').not.toMatch(/#0a84ff/i);
    const nonZeroRadii = Array.from(stationCss.matchAll(/border-radius:\s*([^;]+);/g))
      .map((m) => m[1]!.trim())
      .filter((val) => val !== '0' && val !== '50%');
    expect(nonZeroRadii, 'FitnessStation.module.css unexpected border-radius').toEqual([]);
    expect(stationCss, 'FitnessStation.module.css @media prefers-reduced-motion').toMatch(
      /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*transition:\s*none;/,
    );
    expect(stationCss, "FitnessStation.module.css :root[data-motion='reduced']").toMatch(
      /:root\[data-motion='reduced'\][\s\S]*transition:\s*none;/,
    );
    expect(stationCss, 'FitnessStation.module.css .fitnessRange').toMatch(
      /\.fitnessRange\s*\{[^}]*border-radius:\s*0;/s,
    );
    expect(stationCss, 'FitnessStation.module.css .fitnessRangeIndicator').toMatch(
      /\.fitnessRangeIndicator\s*\{[^}]*border-radius:\s*0;/s,
    );
    expect(stationCss, 'FitnessStation.module.css .fitnessRangeBtn').toMatch(
      /\.fitnessRangeBtn\s*\{[^}]*border-radius:\s*0;/s,
    );
    expect(stationCss, 'FitnessStation.module.css .fitnessScanLine').toMatch(
      /\.fitnessScanLine\s*\{\s*animation:\s*none;/s,
    );
    for (const file of ['FitnessStation.tsx', 'index.ts']) {
      const src = readFileSync(join(dir, file), 'utf8');
      expect(src, file).not.toMatch(new RegExp('!' + 'import' + 'ant'));
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(src, file).not.toMatch(
        new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
      );
      expect(src, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
  });
});
