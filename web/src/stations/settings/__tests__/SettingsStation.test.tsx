import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { HARNESS_SPECS } from '../../../data/harnesses';
import { StationProvider } from '../../../shell/useStation';
import { SettingsStation } from '../SettingsStation';

function renderSettings(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/settings']}>
      <StationProvider>
        <SettingsStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
}

describe('P6b SettingsStation read-only shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('renders General, Appearance, Harnesses, Stations, and Connections tabs', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('settings-station')).toHaveAttribute('data-station-state', 'local');
    for (const word of ['general', 'appearance', 'harnesses', 'stations']) {
      expect(screen.getByTestId(`menubar-word-${word}`)).toBeInTheDocument();
    }
    expect(screen.getByTestId('settings-tab-connections')).toBeInTheDocument();
    expect(screen.getByTestId('settings-harness-rows')).toBeInTheDocument();
    expect(screen.getByTestId('settings-harnesses-source')).toHaveTextContent(
      'VetaOS built-in roster · Static list · not live status',
    );
  });

  it('Appearance exposes theme and glass controls with local preferences', () => {
    render(
      <MemoryRouter initialEntries={['/settings?settings=appearance']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('settings-theme-light'));
    expect(document.documentElement.dataset.theme).toBe('light');
    fireEvent.click(screen.getByTestId('settings-glass-solid'));
    expect(document.documentElement.dataset.glass).toBe('solid');
  });

  it('Connections lists the decision sources read-only with no connect controls', () => {
    render(
      <MemoryRouter initialEntries={['/settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('settings-tab-connections'));
    expect(screen.getByTestId('settings-connection-brightspace')).toHaveTextContent(
      'Brightspace via MCPHub',
    );
    expect(screen.getByTestId('settings-connection-hevy')).toBeInTheDocument();
    expect(screen.getByTestId('settings-connection-myfitnesspal')).toBeInTheDocument();
    expect(screen.getByTestId('settings-connection-fitdays')).toBeInTheDocument();
    expect(screen.getByTestId('settings-connection-alpaca')).toBeInTheDocument();
    expect(screen.getByTestId('settings-connection-savant-olympus')).toHaveTextContent(
      'Not connected',
    );
    expect(screen.getByTestId('settings-connections-note')).toHaveTextContent(
      'Connection status is not tracked yet. Sources VetaOS will read:',
    );
    expect(screen.getByTestId('settings-connections-note')).not.toHaveTextContent(
      new RegExp(['connectors', 'inventory'].join('-')),
    );
    expect(screen.queryByRole('button', { name: /connect/i })).toBeNull();
  });

  it('Harnesses come only from the static roster and never from engineStore or demo state', () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '..', 'SettingsStation.tsx'),
      'utf8',
    );
    expect(source).not.toMatch(/useEngine|DEMO_SNAPSHOT|engineStore/);
    renderSettings();
    expect(screen.getByTestId('settings-harness-rows').children).toHaveLength(HARNESS_SPECS.length);
    expect(document.querySelectorAll('[data-testid^="settings-harness-unavailable-"]')).toHaveLength(0);
  });

  it('denied source hides settings data and shows denial text', () => {
    renderSettings('denied');
    expect(screen.getByTestId('settings-harnesses-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('settings-harnesses-source')).toHaveTextContent(
      'VetaOS built-in roster · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(/Claude Opus|GPT-6\.1|Hermes Agent/);
    expect(screen.queryByTestId('settings-harness-rows')).toBeNull();
  });

  it('empty source renders the empty state and source label', () => {
    renderSettings('empty');
    expect(screen.getByTestId('settings-harnesses-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('settings-harnesses-source')).toHaveTextContent(
      'VetaOS built-in roster · Empty · as of —',
    );
  });

  it('reaches Settings from the solar shell and Back restores focus', () => {
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-settings'));
    expect(document.documentElement.dataset.domain).toBe('settings');
    fireEvent.click(screen.getByTestId('settings-back'));
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });

  it('T9: Settings files contain zero forbidden CSS/DOM patterns and zero --apple-* tokens', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const cssFiles = ['SettingsStation.module.css', 'SettingsEngine.module.css'];
    for (const file of cssFiles) {
      const css = readFileSync(join(dir, file), 'utf8');
      expect(css, file).not.toMatch(new RegExp(`!${'important'}`));
      expect(css, file).not.toMatch(/#[A-Za-z_-]/);
      expect(css, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(css, file).not.toMatch(/rgba?\(/);
      expect(css, file).not.toMatch(/https?:\/\//);
      expect(css, file).not.toMatch(/--apple-/);
    }

    const forbidden = [
      new RegExp(`dangerouslySet${'InnerHTML'}`),
      new RegExp(`inner${'HTML'}`),
      new RegExp(`insertAdjacent${'HTML'}`),
      new RegExp(`eval${'\\('}`),
    ];
    const tsxFiles = [
      'SettingsStation.tsx',
      'settingsAnchor.ts',
      'settingsSelection.ts',
      'index.ts',
    ];
    for (const file of tsxFiles) {
      const src = readFileSync(join(dir, file), 'utf8');
      expect(src, file).not.toMatch(/--apple-/);
      expect(src, file).not.toMatch(forbidden[0]!);
      expect(src, file).not.toMatch(forbidden[1]!);
      expect(src, file).not.toMatch(forbidden[2]!);
      expect(src, file).not.toMatch(forbidden[3]!);
    }
  });
});
