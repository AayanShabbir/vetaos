import type { JSX } from 'react';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import { resolveHarness, useEngineMap } from '../../../../data/engineMapStore';
import { HARNESS_PROVENANCE, RIG_SNAPSHOT } from '../../../../data/engine';
import { HARNESS_SAMPLE } from '../../overview/overviewSample';
import styles from './ServiceWall.module.css';

type Tone = 'working' | 'idle' | 'attention' | 'offline' | 'unread';

const NOT_READ = 'Not read yet';

const TONE_CLASS: Record<Tone, string | undefined> = {
  working: styles.lightWorking,
  idle: styles.lightIdle,
  attention: styles.lightAttention,
  offline: styles.lightOffline,
  unread: styles.lightUnread,
};

function Tile({ label, word, tone }: { label: string; word: string; tone: Tone }) {
  return (
    <li className={tone === 'unread' ? `${styles.tile} ${styles.unread}` : styles.tile}>
      <span className={`${styles.light} ${TONE_CLASS[tone] ?? ''}`} aria-hidden="true" />
      <span className={styles.label}>{label}</span>
      <span className={styles.word}>{word}</span>
    </li>
  );
}

export function ServiceWall(): JSX.Element {
  const { overrides } = useEngineMap();
  const harness = (id: string) =>
    HARNESS_PROVENANCE.some((item) => item.id === id) ? resolveHarness(id, overrides) : null;
  const linkUnread = RIG_SNAPSHOT.link === NOT_READ;

  const rack = (machine: 'Mac' | 'Rig' | 'Cloud') => (
    <div className={styles.rack} role="group" aria-label={`${machine} rack`}>
      <h3 className={styles.rackTitle}>{machine}</h3>
      <ul className={styles.tiles}>
        {HARNESS_SPECS.filter((spec) => HARNESS_SAMPLE[spec.id]?.machine === machine).map((spec) => {
          const resolved = harness(spec.id);
          return (
            <Tile
              key={spec.id}
              label={spec.name}
              word={resolved?.holoLabel || 'Idle'}
              tone={resolved?.holoStatus ?? spec.holoStatus}
            />
          );
        })}
      </ul>
    </div>
  );

  return (
    <section className={styles.wall} aria-label="Service wall">
      {rack('Mac')}
      <div className={styles.link} aria-label={`Link: ${RIG_SNAPSHOT.link}`}>
        <svg className={styles.linkSvg} viewBox="0 0 96 8" aria-hidden="true">
          <line
            x1="0"
            y1="4"
            x2="96"
            y2="4"
            className={linkUnread ? `${styles.linkStroke} ${styles.linkDash}` : styles.linkStroke}
          />
        </svg>
        <span className={styles.linkWord}>{RIG_SNAPSHOT.link}</span>
      </div>
      {rack('Rig')}
      {rack('Cloud')}
    </section>
  );
}
