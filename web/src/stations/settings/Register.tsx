import { Panel } from '../../components/deck';
import { useOptics } from '../../hooks/useOptics';
import { useMotionLevel } from '../../motion';
import { readOwnerName } from '../../shell/boot/bootPlan';
import { useSound } from '../../sound';
import { EFFECTS_KEY, useEffectLevel } from './effects';
import { useLocalSource } from './parts';
import styles from './SettingsStation.module.css';

/** Every setting there is, what it is now and the name it is kept under. For windows with room to spare. */
export function Register() {
  const { optics } = useOptics();
  const motion = useMotionLevel();
  const effects = useEffectLevel();
  const sound = useSound();
  const name = readOwnerName();
  const volume = Math.round(sound.volume * 100);
  const rows = [
    ['Name', name ?? 'not set', name === null, 'vetaos.profile.name'],
    ['Theme', optics.theme, optics.theme === 'dark', 'vetaos.v4.theme'],
    ['More contrast', optics.highContrast ? 'on' : 'off', !optics.highContrast, 'vetaos.v3.highContrast'],
    ['Motion', motion, motion === 'full', 'vetaos.v3.reducedMotion, vetaos.motion.calm'],
    ['Effects', effects, effects === 'full', EFFECTS_KEY],
    ['Transparency', optics.reduceTransparency ? 'reduced' : 'not reduced', !optics.reduceTransparency, 'vetaos.v4.reduceTransparency'],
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
              {asShipped ? '' : ' · changed by you'}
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
