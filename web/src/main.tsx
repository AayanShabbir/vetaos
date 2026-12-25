import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './tokens/tokens.css';
import './tokens/apple.css';
import './tokens/hud.css';
import './styles/base.css';
import { registerDeviceActions } from './actions/deviceActions';
import { OWNER_ACCOUNT_ID, readDesktopMachine } from './desktop/bridge';
import { App } from './ProductionApp';
import { refuseApiCalls, routerBase, SAMPLE_ONLY } from './publicPath';
import { ColdStart, type BootCheck } from './shell/boot';
import { armFirstPaint } from './shell/solar/firstPaint';
import { armSound, play } from './sound';

function FirstPaintSignal() {
  useEffect(() => {
    armFirstPaint();
  }, []);
  return null;
}

/** A static host can answer an unknown path with the page itself, so an answer counts only as JSON. */
const answers = (url: string) => async () => {
  const reply = await fetch(url, { cache: 'no-store' });
  return reply.ok && reply.headers.get('content-type')?.includes('json') ? 'ok' : 'off';
};

function bootChecks(): BootCheck[] {
  // The public sample site has no bridge by design, so there is nothing to check and nothing is at fault.
  if (SAMPLE_ONLY) return [];
  const desktop = window.vetaosDesktop;
  if (!desktop) {
    return [
      { id: 'bridge', label: 'Local bridge', run: answers('/api/health') },
      { id: 'savant', label: 'Savant', run: answers('/api/savant/snapshot') },
    ];
  }
  // The desktop app refuses /api, and its start may send nothing upstream: only what is on this machine is asked.
  const checks: BootCheck[] = [];
  const { store, machine } = desktop;
  if (store) {
    checks.push({
      id: 'store',
      label: 'Local store',
      run: async () => {
        // A read that was refused has no state.
        const reply: unknown = await store.cache.read(OWNER_ACCOUNT_ID);
        return typeof reply === 'object' && reply !== null && 'state' in reply ? 'ok' : 'off';
      },
    });
  }
  if (machine) {
    checks.push({
      id: 'machine',
      label: 'This machine',
      run: async () => ((await readDesktopMachine()).state === 'live' ? 'ok' : 'off'),
    });
  }
  return checks;
}

/** The gallery and the lab are workbenches outside the shell: they open at once. */
function opensInShell(): boolean {
  const path = window.location.pathname.slice(routerBase().replace(/\/$/, '').length);
  return !/^\/(gallery|lab)(\/|$)/.test(path);
}

function Boot() {
  const [on, setOn] = useState(opensInShell);
  const [checks] = useState(bootChecks);

  useEffect(() => armSound(), []);

  if (!on) return null;
  return (
    <ColdStart
      checks={checks}
      onDone={({ skipped }) => {
        setOn(false);
        // A browser gives sound only after a key or a click, and skipping is one.
        if (skipped) play('powerUp');
      }}
    />
  );
}

if (SAMPLE_ONLY) refuseApiCalls();
registerDeviceActions();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Missing #root mount element');
}

createRoot(rootEl).render(
  <StrictMode>
    <FirstPaintSignal />
    <App />
    <Boot />
  </StrictMode>,
);
