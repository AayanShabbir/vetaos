import { useState } from 'react';
import { Btn, KeyValue, Meta, Panel, Segments, StateChip } from '../../../components/kit/kit';
import { useOptics } from '../../../hooks/useOptics';
import styles from './EngineSystemView.module.css';
import {
  MACHINE_INFO,
  MCP_STATEMENT,
  MINUTES_MAX,
  MINUTES_MIN,
  REVIEW_ORDER,
  ROLES_SOURCE,
  ROLE_FACTS,
  clearDefaults,
  defaultRequest,
  harnessLabel,
  harnessOnMachine,
  readDefaults,
  writeDefaults,
  type MachineId,
  type RequestDefaults,
} from './systemData';

export function SystemMachineCard({ machine }: { machine: MachineId }) {
  const info = MACHINE_INFO[machine];
  return (
    <Panel id="system-rig" className={styles.card} title="Engine link and health" meta="Read-only · No live reader">
      <div id="system-rig-details" className={styles.stack}>
        <KeyValue
          rows={[
            ['Host', info.host],
            ['Link', info.link],
            ['Health endpoint', info.healthEndpoint],
            [
              'Health',
              <StateChip key="health" id="system-health-status" tone="idle">
                Not checked
              </StateChip>,
            ],
          ]}
        />
      </div>
      <Meta>{info.healthNote}</Meta>
    </Panel>
  );
}

export function SystemHarnessRolesCard({ machine }: { machine: MachineId }) {
  const machineLabel = MACHINE_INFO[machine].label;
  return (
    <Panel
      id="system-runtimes"
      className={styles.card}
      title="Harnesses and roles"
      meta={`Checked-in copy of ${ROLES_SOURCE} · Read-only`}
    >
      <div id="system-runtime-rows">
        <table className={styles.rolesTable} aria-label="Harness roles">
          <thead>
            <tr>
              <th scope="col">Harness</th>
              <th scope="col">Kinds · first is default</th>
              <th scope="col">May dispatch</th>
              <th scope="col">On {machineLabel}</th>
            </tr>
          </thead>
          <tbody>
            {ROLE_FACTS.map((fact) => (
              <tr key={fact.key}>
                <td>
                  <code className={styles.key}>{fact.key}</code>
                </td>
                <td>{fact.kinds.join(' · ')}</td>
                <td>{fact.mayDispatch.join(', ')}</td>
                <td className={harnessOnMachine(fact.key, machine) ? styles.on : styles.off}>
                  {harnessOnMachine(fact.key, machine) ? 'Yes' : 'No'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className={styles.rolesFoot}>
        <Meta>Review order: {REVIEW_ORDER.join(' → ')} (roles.toml [review])</Meta>
        <Meta>403 role_mismatch / role_forbidden in roles.toml. Machine column: sample.</Meta>
      </div>
    </Panel>
  );
}

export function SystemLimitsCard({ machine }: { machine: MachineId }) {
  const info = MACHINE_INFO[machine];
  return (
    <Panel id="system-limits" className={styles.card} title="Limits" meta="Read-only · File and line for each limit">
      <Meta>{info.limitsIntro}</Meta>
      <ul id="system-limits-list" className={styles.factList}>
        {info.limits.map((item) => (
          <li key={item.label} className={styles.factRow}>
            <span className={styles.factLabel}>{item.label}</span>
            <span className={styles.factValue}>{item.value}</span>
            <code className={styles.ref}>{item.ref}</code>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

export function SystemAccessCard({ machine }: { machine: MachineId }) {
  const info = MACHINE_INFO[machine];
  return (
    <Panel
      id="system-security-posture"
      className={styles.card}
      title="Access and keys"
      meta="Read-only · Status only, never a value"
    >
      <ul id="system-access-keys" className={styles.factList}>
        {info.keys.map((item) => (
          <li key={item.name} className={styles.factRow}>
            <code className={`${styles.key} ${styles.factLabel}`}>{item.name}</code>
            <StateChip tone="idle">Not reported</StateChip>
            <code className={styles.ref}>{item.ref}</code>
          </li>
        ))}
      </ul>
      <Meta>{info.keysNote}</Meta>
    </Panel>
  );
}

export function SystemIntegrationsCard({ machine }: { machine: MachineId }) {
  const info = MACHINE_INFO[machine];
  return (
    <Panel id="system-mcp-hooks" className={styles.card} title="MCP and hooks" meta="Read-only">
      <Meta>{MCP_STATEMENT}</Meta>
      <KeyValue rows={info.integrations.map((row) => [row.label, row.value] as const)} />
    </Panel>
  );
}

export function SystemDefaultsCard({ machine }: { machine: MachineId }) {
  const info = MACHINE_INFO[machine];
  const [stored, setStored] = useState<RequestDefaults>(() => readDefaults(machine));
  const [draft, setDraft] = useState(() => String(stored.minutes));

  const options = info.harnessIds.map((id) => ({
    value: id,
    label: harnessLabel(id),
    id: `system-default-harness-${id}`,
  }));

  const save = (next: RequestDefaults) => {
    setStored(next);
    writeDefaults(machine, next);
  };

  const selectHarness = (harness: string) => save({ harness, minutes: stored.minutes });

  const onMinutesChange = (raw: string) => {
    setDraft(raw);
    const parsed = Number.parseInt(raw, 10);
    if (Number.isInteger(parsed) && parsed >= MINUTES_MIN && parsed <= MINUTES_MAX) {
      save({ harness: stored.harness, minutes: parsed });
    }
  };

  const commitMinutes = (raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    const minutes = Number.isFinite(parsed)
      ? Math.min(MINUTES_MAX, Math.max(MINUTES_MIN, parsed))
      : stored.minutes;
    setDraft(String(minutes));
    if (minutes !== stored.minutes) save({ harness: stored.harness, minutes });
  };

  const reset = () => {
    clearDefaults(machine);
    const next = defaultRequest(machine);
    setStored(next);
    setDraft(String(next.minutes));
  };

  return (
    <Panel
      id="system-request-defaults"
      className={`${styles.card} ${styles.grow}`}
      title="Request defaults"
      meta={`For ${info.label} · 5–480 min (engine/veta_engine/dispatch.py:583)`}
      actions={
        <Btn id="system-defaults-reset" variant="quiet" onClick={reset}>
          Reset
        </Btn>
      }
    >
      <Segments
        label="Harness"
        ariaLabel={`Preferred harness for ${info.label}`}
        value={stored.harness}
        onSelect={selectHarness}
        options={options}
      />
      <div className={styles.budgetRow}>
        <span className={styles.budgetLabel}>Minute budget</span>
        <input
          id="system-budget-minutes"
          className={styles.budgetInput}
          type="number"
          min={MINUTES_MIN}
          max={MINUTES_MAX}
          step={5}
          aria-label={`Minute budget for ${info.label}`}
          value={draft}
          onChange={(event) => onMinutesChange(event.target.value)}
          onBlur={(event) => commitMinutes(event.target.value)}
        />
        <span className={styles.budgetRange}>5–480 min</span>
      </div>
      <div className={styles.defaultsFoot}>
        <Meta>
          <span id="system-defaults-note">Saved on this device only.</span> No backend exists to write engine config.
        </Meta>
      </div>
    </Panel>
  );
}

export function SystemAppearanceCard() {
  const { optics, setEarthBackdrop, setReducedMotion, setHighContrast, setReduceTransparency } = useOptics();
  const switches = [
    {
      id: 'sys-switch-earth-backdrop',
      label: 'Earth behind tabs',
      desc: 'Keep 3D Earth visible behind tabs.',
      checked: optics.earthBackdrop === 'on',
      toggle: () => setEarthBackdrop(optics.earthBackdrop === 'on' ? 'off' : 'on'),
    },
    {
      id: 'sys-switch-motion',
      label: 'Reduced motion',
      desc: 'Freeze Earth rotation & dock sweep.',
      checked: optics.reducedMotion,
      toggle: () => setReducedMotion(!optics.reducedMotion),
    },
    {
      id: 'sys-switch-contrast',
      label: 'High contrast',
      desc: 'Opaque plates & crisp focus rings.',
      checked: optics.highContrast,
      toggle: () => setHighContrast(!optics.highContrast),
    },
    {
      id: 'sys-switch-transparency',
      label: 'Reduce transparency',
      desc: 'Use opaque surfaces.',
      checked: optics.reduceTransparency,
      toggle: () => setReduceTransparency(!optics.reduceTransparency),
    },
  ];

  return (
    <Panel
      id="system-optics-studio"
      className={`${styles.card} ${styles.grow}`}
      title="Appearance"
      meta="This window · same on every machine"
    >
      <div className={styles.switches}>
        {switches.map((item) => (
          <div key={item.id} className={styles.switchRow}>
            <div>
              <span>{item.label}</span>
              <span className={styles.switchDesc}>{item.desc}</span>
            </div>
            <Btn
              id={item.id}
              variant={item.checked ? 'chosen' : 'outline'}
              className={styles.switch}
              role="switch"
              aria-checked={item.checked}
              aria-label={`Toggle ${item.label}`}
              onClick={item.toggle}
            >
              {item.checked ? 'On' : 'Off'}
            </Btn>
          </div>
        ))}
      </div>
      <Meta>
        <span id="system-optics-readout">
          Theme {optics.theme} · Glass {optics.glass} · Fringe {optics.fringe} · Tilt {optics.tilt} · Sky {optics.sky}
        </span>
      </Meta>
    </Panel>
  );
}
