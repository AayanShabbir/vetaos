import { useMemo, useState } from 'react';
import { BodyHologram, isRegion, type Source } from '../../body';
import { sampleBody, type SampleKind } from '../../body/bodySample';
import type { BodyStats } from '../../body/bodyScene';
import { Btn, Meta, Segments } from '../../components/kit/kit';
import { useOptics } from '../../hooks/useOptics';
import styles from './BodyLab.module.css';

const KINDS: readonly { value: SampleKind; label: string }[] = [
  { value: 'push', label: 'Push day' },
  { value: 'legs', label: 'Leg day' },
  { value: 'rested', label: 'Rested' },
  { value: 'partial', label: 'Some unknown' },
  { value: 'unknown', label: 'All unknown' },
  { value: 'injured', label: 'Injured' },
];
const SOURCES: readonly { value: Source['state']; label: string }[] = [
  { value: 'sample', label: 'Sample' },
  { value: 'stale', label: 'Stale' },
];
const MOTION = [
  { value: 'full', label: 'Moving' },
  { value: 'still', label: 'Still' },
] as const;

const SIZES = [
  { value: 'full', label: 'Full' },
  { value: 'compact', label: 'Compact' },
] as const;

const isKind = (value: string | null): value is SampleKind => KINDS.some((item) => item.value === value);

/** /lab/body: the hero alone, with every state one press away. ?state=, ?muscle= and ?motion=still open one directly. */
export default function BodyLab() {
  const query = useMemo(() => new URLSearchParams(window.location.search), []);
  const { optics } = useOptics();
  const [kind, setKind] = useState<SampleKind>(() => {
    const asked = query.get('state');
    return isKind(asked) ? asked : 'push';
  });
  const [source, setSource] = useState<Source['state']>('sample');
  const [motion, setMotion] = useState<'full' | 'still' | null>(() =>
    query.get('motion') === 'still' ? 'still' : null,
  );
  const [readAt, setReadAt] = useState(() => Date.now());
  const [stats, setStats] = useState<BodyStats | null>(null);
  const [compact, setCompact] = useState(() => query.has('compact'));
  const [off3d, setOff3d] = useState(false);
  const asked = query.get('muscle');
  const still = motion === null ? optics.reducedMotion : motion === 'still';

  const state = useMemo(() => {
    const body = sampleBody(kind, readAt);
    if (source !== 'stale' || kind === 'unknown') return body;
    const old = new Date(readAt - 26 * 3_600_000).toISOString();
    return {
      ...body,
      source: { state: 'stale' as const, asOf: old, reason: 'Sample of an old reading' },
      heart: undefined,
    };
  }, [kind, source, readAt]);

  return (
    <main className={styles.lab}>
      <header className={styles.bar}>
        <h1>Body hologram</h1>
        <Meta>Sample data, invented for this page</Meta>
        <Segments ariaLabel="Sample" options={KINDS} value={kind} onSelect={setKind} />
        <Segments ariaLabel="Source" options={SOURCES} value={source} onSelect={setSource} />
        <Segments ariaLabel="Motion" options={MOTION} value={still ? 'still' : 'full'} onSelect={setMotion} />
        <Btn onClick={() => setReadAt(Date.now())}>New reading</Btn>
        <Segments
          ariaLabel="Size"
          options={SIZES}
          value={compact ? 'compact' : 'full'}
          onSelect={(size) => setCompact(size === 'compact')}
        />
        <Btn aria-pressed={off3d} onClick={() => setOff3d((on) => !on)}>
          {off3d ? '3D on' : '3D off'}
        </Btn>
        {stats ? (
          <Meta className={styles.stats}>
            <span data-testid="body-stats">
              {`${stats.calls} draws · ${Math.round(stats.triangles / 1000)}k triangles · ${Math.round(stats.targetBytes / 1048576)} MB targets · ${Math.round(stats.textureBytes / 1048576)} MB map · ${stats.level}`}
            </span>
          </Meta>
        ) : null}
      </header>
      <div
        className={styles.hero}
        data-compact={compact || undefined}
        style={compact ? { width: Number(query.get('compact')) || 640 } : undefined}
      >
        <BodyHologram
          key={off3d ? 'off' : 'on'}
          state={state}
          reduced={still}
          initial={isRegion(asked) ? asked : null}
          compact={compact}
          onStats={setStats}
          {...(off3d ? { loadThree: noThree } : {})}
        />
      </div>
    </main>
  );
}

const noThree = () => Promise.reject(new Error('3D is switched off on the lab page'));
