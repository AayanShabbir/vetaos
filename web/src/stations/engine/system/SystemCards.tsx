import { useEffect, useMemo, useState } from 'react';
import { registerActions, type NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Btn, Meta, StateChip } from '../../../components/kit/kit';
import { useOptics } from '../../../hooks/useOptics';
import {
  harnessOnMachine,
  MACHINE_INFO,
  MCP_STATEMENT,
  REVIEW_ORDER,
  ROLES_SOURCE,
  ROLE_FACTS,
  type MachineId,
} from './systemData';
import styles from './SystemCards.module.css';

/** What is bundled from the repository: true when this was built, and maybe not on the machine now. */
export const fromCode = (reason: string): Source => ({ state: 'stale', asOf: null, reason });

interface CardProps {
  machine: MachineId;
  hidden?: boolean;
}

export function SystemMachineCard({ machine, hidden }: CardProps) {
  const info = MACHINE_INFO[machine];
  return (
    <Panel
      id="system-rig"
      hidden={hidden}
      title="Engine link and health"
      source={{ state: 'unknown', asOf: null, reason: 'No live reader asks this machine.' }}
    >
      <dl id="system-rig-details" className={styles.facts}>
        <dt>Health</dt>
        <dd>
          <StateChip id="system-health-status" tone="idle">
            Not checked
          </StateChip>
        </dd>
        <dt>Host</dt>
        <dd>{info.host}</dd>
        <dt>Link</dt>
        <dd>{info.link}</dd>
        <dt>Endpoint</dt>
        <dd>{info.healthEndpoint}</dd>
      </dl>
      <Meta>{info.healthNote}</Meta>
    </Panel>
  );
}

export function SystemHarnessRolesCard({ machine, hidden }: CardProps) {
  return (
    <Panel
      id="system-runtimes"
      hidden={hidden}
      title="Harnesses and roles"
      source={fromCode(
        `Read-only copy of ${ROLES_SOURCE}. Review order: ${REVIEW_ORDER.join(' → ')}. Machine column: sample.`,
      )}
    >
      <div id="system-runtime-rows">
        <table className={styles.roles} aria-label="Harness roles">
          <thead>
            <tr>
              <th scope="col">Harness</th>
              <th scope="col">Kinds, default first</th>
              <th scope="col">Starts</th>
              <th scope="col">On {MACHINE_INFO[machine].label}</th>
            </tr>
          </thead>
          <tbody>
            {ROLE_FACTS.map((fact) => {
              const here = harnessOnMachine(fact.key, machine);
              return (
                <tr key={fact.key} data-here={here}>
                  <th scope="row">{fact.key}</th>
                  <td>{fact.kinds.join(' · ')}</td>
                  <td>{fact.mayDispatch.map((name) => (name === '*' ? 'all' : name === fact.key ? 'itself' : name)).join(', ')}</td>
                  <td>{here ? '■ Yes' : 'No'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

export function SystemAccessCard({ machine }: CardProps) {
  const info = MACHINE_INFO[machine];
  return (
    <Panel
      id="system-security-posture"
      title="Keys"
      source={{ state: 'unknown', asOf: null, reason: 'No reader says which keys are set. Read-only.' }}
    >
      <ul id="system-access-keys" className={styles.keys}>
        {info.keys.map((item) => (
          <li key={item.name} title={item.ref}>
            <span className={styles.key}>{item.name}</span>
            <span className={styles.ref}>{item.ref.split('/').pop()}</span>
            <StateChip tone="idle">Not reported</StateChip>
          </li>
        ))}
      </ul>
      <Meta>{info.keysNote}</Meta>
    </Panel>
  );
}

/** Every file that a limit or a key of this machine comes from, with the pieces of it that say so. */
function codeOf({ limits, keys }: (typeof MACHINE_INFO)[MachineId]): [file: string, pieces: string[]][] {
  const files = new Map<string, string[]>();
  const add = (file: string, piece: string) => files.set(file, [...(files.get(file) ?? []), piece]);
  for (const limit of limits) for (const piece of limit.code) add(limit.file, piece);
  for (const key of keys) if (key.ref.includes('/')) add(key.ref, key.name);
  return [...files];
}

/** Below 2400px the rows of Limits and Keys have no room for their source, so it stands here. */
export function SystemCodeCard({ machine, hidden }: CardProps) {
  return (
    <Panel
      id="system-code"
      hidden={hidden}
      title="Limits and keys in the code"
      source={{ state: 'stale', asOf: null }}
    >
      <dl className={styles.facts} data-code="">
        {codeOf(MACHINE_INFO[machine]).map(([file, pieces]) => (
          <div key={file} className={styles.pair}>
            <dt>{file}</dt>
            <dd>{pieces.join(' · ')}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

export function SystemIntegrationsCard({ machine, hidden }: CardProps) {
  return (
    <Panel id="system-mcp-hooks" hidden={hidden} title="MCP and hooks" source={fromCode(MCP_STATEMENT)}>
      <dl className={styles.facts}>
        {MACHINE_INFO[machine].integrations.map((row) => (
          <div key={row.label} className={styles.pair}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

export function SystemAppearanceCard({ hidden }: { hidden?: boolean }) {
  const { optics, setReducedMotion, setHighContrast, setReduceTransparency } = useOptics();
  const [readAt, setReadAt] = useState(() => new Date().toISOString());
  const switches = [
    {
      id: 'sys-switch-motion',
      label: 'Reduced motion',
      desc: 'Still frames that keep updating.',
      checked: optics.reducedMotion,
      set: setReducedMotion,
    },
    {
      id: 'sys-switch-contrast',
      label: 'High contrast',
      desc: 'Stronger ink and lines.',
      checked: optics.highContrast,
      set: setHighContrast,
    },
    {
      id: 'sys-switch-transparency',
      label: 'Reduce transparency',
      desc: 'Use opaque surfaces.',
      checked: optics.reduceTransparency,
      set: setReduceTransparency,
    },
  ];

  return (
    <Panel id="system-optics-studio" hidden={hidden} title="Appearance" source={{ state: 'live', asOf: readAt }}>
      <div className={styles.switches}>
        {switches.map((item) => (
          <div key={item.id} className={styles.switchRow}>
            <span>{item.label}</span>
            <Meta>{item.desc}</Meta>
            <Btn
              id={item.id}
              variant={item.checked ? 'chosen' : 'outline'}
              className={styles.switch}
              role="switch"
              aria-checked={item.checked}
              aria-label={`Toggle ${item.label}`}
              onClick={() => {
                item.set(!item.checked);
                setReadAt(new Date().toISOString());
              }}
            >
              {item.checked ? 'On' : 'Off'}
            </Btn>
          </div>
        ))}
      </div>
      <Meta>
        <span id="system-optics-readout">Theme {optics.theme}</span> · this window, the same on every machine
      </Meta>
    </Panel>
  );
}

export type ReferenceId = 'link' | 'code' | 'roles' | 'hooks' | 'appearance' | 'files';
export const REFERENCES: readonly { id: ReferenceId; label: string }[] = [
  { id: 'link', label: 'Link and health' },
  { id: 'code', label: 'In the code' },
  { id: 'roles', label: 'Roles' },
  { id: 'hooks', label: 'MCP and hooks' },
  { id: 'files', label: 'Config files' },
  { id: 'appearance', label: 'Appearance' },
];

/** The same choice by name, for the command line and for Veta. */
export function useShowReference(show: (id: ReferenceId) => void) {
  const action = useMemo<NamedAction>(
    () => ({
      name: 'system.show',
      label: (id) => `Show ${REFERENCES.find((item) => item.id === id)?.label ?? 'a part of System'}`,
      blocked: (id) => (REFERENCES.some((item) => item.id === id) ? null : 'There is no such part on this screen.'),
      run: (id) => show(id as ReferenceId),
    }),
    [show],
  );
  useEffect(() => registerActions([action]), [action]);
}
