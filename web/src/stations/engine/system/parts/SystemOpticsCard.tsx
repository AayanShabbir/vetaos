import { SYSTEM_SECURITY_ITEMS, SYSTEM_STORAGE } from '../../../../data/engine';
import { Btn, KeyValue, Panel } from '../../../../components/kit/kit';
import { useOptics } from '../../../../hooks/useOptics';
import styles from '../EngineSystemView.module.css';

export function SystemSecurityCard() {
  return (
    <Panel id="system-security-posture" className={styles.panel} title="Security & access">
      <ul className={styles.securityList}>
        {SYSTEM_SECURITY_ITEMS.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </Panel>
  );
}

export function SystemOpticsCard() {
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
    <Panel id="system-optics-studio" className={styles.panel} title="Appearance">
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
    </Panel>
  );
}

export function SystemStorageCard() {
  return (
    <Panel id="system-storage" className={styles.panel} title="Storage & sync">
      <KeyValue
        rows={[
          ['Knowledge snapshot', <span id="system-snapshot-date">{SYSTEM_STORAGE.snapshotDate}</span>],
          ['Local cache size', SYSTEM_STORAGE.cacheSize],
          ['Knowledge notes', <span id="system-knowledge-count">{SYSTEM_STORAGE.knowledgeNotes}</span>],
          ['Savant sync', SYSTEM_STORAGE.savantSync],
          ['Next sync', SYSTEM_STORAGE.nextSync],
        ]}
      />
    </Panel>
  );
}
