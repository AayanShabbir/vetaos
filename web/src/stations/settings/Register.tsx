import { Panel } from '../../components/deck';
import { useMotionLevel } from '../../motion';
import { readOwnerName } from '../../shell/boot/bootPlan';
import { useSound } from '../../sound';
import { EFFECTS_KEY, useEffectLevel } from './effects';
import { useLook, useSystemStill } from './look';
import { useLocalSource } from './parts';
import styles from './SettingsStation.module.css';

/** Every setting there is and what it is now. It stands where the pane leaves room; a wide window adds the names. */
export function Register() {
  const look = useLook();
  const motion = useMotionLevel();
  const systemStill = useSystemStill();
  const effects = useEffectLevel();
  const sound = useSound();
  // Said, not shown: this list is also on the page that promises to show no value.
  const named = readOwnerName() !== null;
  const volume = Math.round(sound.volume * 100);
  const rows = [
    ['Name', named ? 'set' : 'not set', !named, 'vetaos.profile.name'],
    ['Theme', look.theme, look.theme === 'dark', 'vetaos.v4.theme'],
    ['More contrast', look.moreContrast ? 'on' : 'off', !look.moreContrast, 'vetaos.v3.highContrast'],
    ['Motion', motion, motion === 'full', 'vetaos.v3.reducedMotion, vetaos.motion.calm'],
    ['Effects', effects, effects === 'full', EFFECTS_KEY],
    ['Transparency', look.lessTransparency ? 'reduced' : 'not reduced', !look.lessTransparency, 'vetaos.v4.reduceTransparency'],
    ['Volume', `${volume}%`, volume === 70, 'vetaos.sound.volume'],
    ['Mute', sound.muted ? 'on' : 'off', !sound.muted, 'vetaos.sound.muted'],
  ] as const;
  return (
    <Panel title="Every setting" source={useLocalSource()}>
      <dl className={styles.registerRows}>
        {rows.map(([label, now, asShipped, key]) => (
          <div key={label}>
            <dt>
              {label}
              {asShipped ? null : <span className={styles.changed}> · {label === 'Motion' && systemStill ? 'asked by your system' : 'changed by you'}</span>}
            </dt>
            <dd className={styles.now} data-default={asShipped || undefined}>
              {now}
            </dd>
            <dd className={styles.low}>{key}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}
