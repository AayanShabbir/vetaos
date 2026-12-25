import { useEffect, useMemo, useState } from 'react';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import { Btn, Meta, Panel } from '../../components/kit/kit';
import { EngineProvider } from '../../data/engineStore';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { LedgerProvider } from '../../ledger/ledgerStore';
import { CommandPalette } from '../../shell/CommandPalette';
import { StationProvider } from '../../shell/useStation';
import styles from './lab.module.css';

function Bench() {
  useKeyboardShortcuts();
  const [pressed, setPressed] = useState<string[]>([]);
  const actions = useMemo(() => {
    const action = (name: string, label: string, blocked?: string): NamedAction => ({
      name,
      label: () => label,
      blocked: () => blocked ?? null,
      run: () => setPressed((was) => [...was, name]),
    });
    return {
      stop: action('sample.stopRun', 'Stop the sample run'),
      approve: action('sample.approve', 'Approve the sample request', 'The sample request has no reviewer yet'),
    };
  }, []);
  useEffect(() => registerActions(Object.values(actions)), [actions]);

  return (
    <main className={styles.bench} data-hud="on">
      <Panel title="Command line" meta="SAMPLE">
        <p>
          Press <kbd>:</kbd> and type sample.stopRun. The command line does not know what it reaches, so it asks for a
          second Enter. sample.approve says why it cannot run.
        </p>
        <div className={styles.buttons}>
          <Btn action={actions.stop}>Stop the sample run</Btn>
          <Btn action={actions.approve}>Approve the sample request</Btn>
        </div>
        <Meta>
          <span data-testid="lab-pressed">{pressed.length ? `Pressed: ${pressed.join(', ')}` : 'Nothing pressed yet'}</span>
        </Meta>
      </Panel>
      <CommandPalette />
    </main>
  );
}

/** Two sample actions that reach nothing, to try the second Enter and a refusal. */
export default function CommandLab() {
  return (
    <EngineProvider>
      <LedgerProvider>
        <StationProvider>
          <Bench />
        </StationProvider>
      </LedgerProvider>
    </EngineProvider>
  );
}
