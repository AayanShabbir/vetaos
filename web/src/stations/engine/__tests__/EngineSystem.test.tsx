import { cleanup, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { defaultsKey } from '../system/systemData';

function renderSystem() {
  return render(
    <MemoryRouter initialEntries={['/engine/system']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('Engine System', () => {
  beforeEach(() => {
    window.localStorage.clear();
    for (const attr of ['data-motion', 'data-contrast', 'data-transparency']) {
      document.documentElement.removeAttribute(attr);
    }
  });

  afterEach(() => {
    cleanup();
  });

  it('shows the Rig settings and the rebuilt cards without fake metrics', () => {
    renderSystem();
    expect(document.getElementById('panel-system')).toBeInTheDocument();

    const rig = document.getElementById('system-rig')!;
    expect(rig).not.toHaveTextContent('GTX');
    expect(rig).toHaveTextContent('Not checked');
    expect(document.querySelectorAll('#system-rig [role="meter"]')).toHaveLength(0);
    expect(document.getElementById('system-load')).toBeNull();
    expect(document.getElementById('system-output')).toBeNull();
    expect(document.getElementById('system-storage')).toBeNull();
    expect(document.getElementById('panel-system')).not.toHaveTextContent('Not read yet');

    const roles = document.getElementById('system-runtimes')!;
    expect(roles).toHaveTextContent('modules/harnesses/roles.toml');
    expect(roles).toHaveTextContent('Read-only');
    expect(roles).toHaveTextContent('lead · core · review');
    expect(roles).toHaveTextContent('Review order: codex → opencode → claude');
    expect(document.querySelectorAll('#system-runtime-rows tbody tr')).toHaveLength(9);
    expect(roles).toHaveTextContent('On Rig');
    expect(roles.querySelectorAll('tbody tr')[0]).toHaveTextContent('No');
    expect(roles.querySelectorAll('tbody tr')[1]).toHaveTextContent('Yes');

    const limits = document.getElementById('system-limits')!;
    expect(limits).toHaveTextContent('Concurrent working runs');
    expect(limits).toHaveTextContent('engine/veta_engine/dispatch.py:31');
    expect(limits).toHaveTextContent('1–20 · 5–480');
    expect(limits).toHaveTextContent('Read-only');

    const access = document.getElementById('system-security-posture')!;
    expect(access).toHaveTextContent('Read-only');
    expect(access).toHaveTextContent('VETA_ENGINE_DSN');
    expect(access).toHaveTextContent('Not reported');
    expect(access).not.toHaveTextContent('postgresql://');
    expect(access.querySelectorAll('#system-access-keys li')).toHaveLength(5);

    expect(document.getElementById('system-mcp-hooks')).toHaveTextContent(
      'MCP servers and hooks live in each coding harness',
    );
    expect(document.getElementById('panel-system')).toHaveTextContent('Example data');
    expect(document.getElementById('panel-system')!.textContent!.match(/Example data/g) ?? []).toHaveLength(1);
  });

  it('changes every card when the machine switcher moves', () => {
    renderSystem();
    fireEvent.click(document.getElementById('system-machine-mac')!);
    expect(document.getElementById('system-rig')).toHaveTextContent('desktop/src/ledgerReadService.mjs');
    expect(document.getElementById('system-rig')).not.toHaveTextContent('compose.rig.yml');
    expect(document.getElementById('system-runtimes')).toHaveTextContent('On Mac');
    expect(document.getElementById('system-limits')).toHaveTextContent('desktop/src/ledgerReadService.mjs:4');
    expect(document.getElementById('system-security-posture')).toHaveTextContent('VETAOS_ENGINE_SESSION_TOKEN');
    expect(document.getElementById('system-mcp-hooks')).toHaveTextContent('on this machine');
    expect(document.getElementById('system-default-harness-claude')).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('panel-system')).toHaveTextContent('Mac machine · Local snapshot · Example data');

    fireEvent.click(document.getElementById('system-machine-cloud')!);
    expect(document.getElementById('system-rig')).toHaveTextContent('Provider-hosted harnesses');
    expect(document.getElementById('system-limits')).toHaveTextContent('engine/veta_engine/dispatch.py:577-585');
    expect(document.getElementById('system-security-posture')).toHaveTextContent('Harness provider keys');
    expect(document.getElementById('system-mcp-hooks')).toHaveTextContent('Provider-side harness configuration');
    expect(document.getElementById('system-default-harness-perplexity')).toHaveAttribute('aria-pressed', 'true');
  });

  it('saves request defaults per machine in localStorage and resets them', () => {
    renderSystem();
    fireEvent.click(document.getElementById('system-default-harness-deepseek')!);
    fireEvent.change(document.getElementById('system-budget-minutes')!, { target: { value: '45' } });
    expect(JSON.parse(window.localStorage.getItem(defaultsKey('rig'))!)).toEqual({
      harness: 'deepseek',
      minutes: 45,
    });
    expect(document.getElementById('system-defaults-note')).toHaveTextContent('Saved on this device only');

    fireEvent.click(document.getElementById('system-machine-mac')!);
    expect(document.getElementById('system-default-harness-claude')).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('system-budget-minutes')).toHaveValue(30);

    fireEvent.click(document.getElementById('system-machine-rig')!);
    expect(document.getElementById('system-default-harness-deepseek')).toHaveAttribute('aria-pressed', 'true');
    expect(document.getElementById('system-budget-minutes')).toHaveValue(45);

    fireEvent.change(document.getElementById('system-budget-minutes')!, { target: { value: '999' } });
    expect(JSON.parse(window.localStorage.getItem(defaultsKey('rig'))!)).toEqual({
      harness: 'deepseek',
      minutes: 45,
    });
    fireEvent.blur(document.getElementById('system-budget-minutes')!);
    expect(document.getElementById('system-budget-minutes')).toHaveValue(480);
    expect(JSON.parse(window.localStorage.getItem(defaultsKey('rig'))!)).toEqual({
      harness: 'deepseek',
      minutes: 480,
    });

    fireEvent.click(document.getElementById('system-defaults-reset')!);
    expect(window.localStorage.getItem(defaultsKey('rig'))).toBeNull();
    expect(document.getElementById('system-budget-minutes')).toHaveValue(30);
    expect(document.getElementById('system-default-harness-codex')).toHaveAttribute('aria-pressed', 'true');
  });

  it('toggles optics switches onto the document root', () => {
    renderSystem();
    fireEvent.click(document.getElementById('sys-switch-motion')!);
    expect(document.getElementById('sys-switch-motion')).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.getAttribute('data-motion')).toBe('reduced');

    fireEvent.click(document.getElementById('sys-switch-contrast')!);
    expect(document.documentElement.getAttribute('data-contrast')).toBe('more');

    fireEvent.click(document.getElementById('sys-switch-transparency')!);
    expect(document.documentElement.getAttribute('data-transparency')).toBe('reduced');
    expect(document.getElementById('system-optics-readout')).toHaveTextContent('Theme');
  });

  it('has no switch that does nothing', () => {
    renderSystem();
    const ids = [...document.querySelectorAll('[role="switch"]')].map((item) => item.id);
    expect(ids).toEqual(['sys-switch-motion', 'sys-switch-contrast', 'sys-switch-transparency']);
    expect(document.getElementById('panel-system')).not.toHaveTextContent(/earth|glass|fringe|tilt|sky/i);
  });

  it('uses three columns at 2400px and up and two columns below', () => {
    const real = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === '(width >= 2400px)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
    try {
      renderSystem();
      // Three settings columns, then the row of checked-in config files with their real text.
      expect(document.querySelectorAll('#panel-system [data-columns] > div')).toHaveLength(4);
      expect(document.querySelectorAll('#panel-system pre')).toHaveLength(3);
      expect(document.querySelector('#panel-system pre')?.textContent).toContain('may_dispatch');
      expect(document.querySelector('#panel-system [data-columns]')).toHaveAttribute('data-columns', '3');
    } finally {
      window.matchMedia = real;
    }
    cleanup();
    renderSystem();
    expect(document.querySelectorAll('#panel-system [data-columns] > div')).toHaveLength(2);
  });
});
