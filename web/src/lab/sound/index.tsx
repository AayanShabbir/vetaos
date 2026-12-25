import { useEffect, useState } from 'react';
import { Btn, DataTable, KeyValue, PageHeading, Panel, StateChip } from '../../components/kit/kit';
import { useOptics } from '../../hooks/useOptics';
import { useMotionLevel } from '../../motion';
import { armSound, CEILING, play, setVolume, SOUND_NAMES, toggleMute, useSound, VOICES, type SoundName } from '../../sound';
import styles from './SoundLab.module.css';
import { measure, type Measured } from './measure';

type Reading = Measured | 'unknown' | undefined;

const level = (reading: Reading) =>
  reading && reading !== 'unknown' ? reading.peakDb.toFixed(1) : reading === 'unknown' ? 'Unknown' : 'Measuring';
const decibels = (reading: Reading) => (typeof reading === 'object' ? `${level(reading)} dBFS` : level(reading));
const milliseconds = (name: SoundName) => `${Math.round(VOICES[name].length * 1000)} ms`;

function Wave({ name, reading, run }: { name: SoundName; reading: Reading; run: number }) {
  const moving = useMotionLevel() === 'full';
  if (!reading || reading === 'unknown') return <p className={styles.none}>{decibels(reading)}</p>;
  const y = (sample: number) => 100 - (sample / CEILING) * 84;
  return (
    <div className={styles.wave}>
      <svg viewBox={`0 0 ${reading.slices.length} 200`} preserveAspectRatio="none" role="img" aria-label={`Waveform of ${VOICES[name].label}`}>
        <path className={styles.ceiling} d={`M0 16H${reading.slices.length}M0 184H${reading.slices.length}`} />
        <path className={styles.zero} d={`M0 100H${reading.slices.length}`} />
        <path
          className={styles.trace}
          d={reading.slices.map(([low, high], i) => `M${i + 0.5} ${y(high) - 0.5}V${y(low) + 0.5}`).join('')}
        />
      </svg>
      {run > 0 && moving ? (
        <span key={run} className={styles.head} style={{ animationDuration: `${reading.seconds}s` }} aria-hidden="true" />
      ) : null}
      <span className={styles.limit}>-18 dBFS ceiling</span>
      <span className={styles.end}>{milliseconds(name)}</span>
    </div>
  );
}

export default function SoundLab() {
  useOptics();
  const sound = useSound();
  const [readings, setReadings] = useState<Partial<Record<SoundName | 'all', Measured | 'unknown'>>>({});
  const [chosen, setChosen] = useState<SoundName>('powerUp');
  const [run, setRun] = useState(0);

  useEffect(() => armSound(), []);

  useEffect(() => {
    let left = false;
    const read = async (key: SoundName | 'all', names: readonly SoundName[]) => {
      const reading = await measure(names).catch(() => 'unknown' as const);
      if (!left) setReadings((all) => ({ ...all, [key]: reading }));
    };
    void (async () => {
      for (const name of SOUND_NAMES) {
        if (left) return;
        await read(name, [name]);
      }
      if (!left) await read('all', SOUND_NAMES);
    })();
    return () => {
      left = true;
    };
  }, []);

  const press = (name: SoundName) => {
    setChosen(name);
    if (play(name)) setRun((n) => n + 1);
  };
  const output = !sound.awake ? 'waits for a key' : sound.muted ? 'muted' : 'on';
  const measured = readings[chosen];
  const waveState =
    measured === undefined ? 'UNKNOWN · measuring' : measured === 'unknown' ? 'UNKNOWN' : 'LIVE';

  return (
    <main className={styles.page}>
      <PageHeading
        title="Sound"
        facts={`${SOUND_NAMES.length} sounds, no files`}
        sources={[
          { id: 'output', name: 'Sound output', tone: sound.awake ? 'ok' : 'idle', state: output },
          {
            id: 'meter',
            name: 'Peak measurement',
            tone: readings.all === 'unknown' ? 'fail' : readings.all ? 'ok' : 'idle',
            state: readings.all === 'unknown' ? 'not available here' : readings.all ? 'done' : 'measuring',
          },
        ]}
      />
      <Panel
        className={styles.hero}
        title={VOICES[chosen].label}
        meta="Rendered in this browser, through the limiter, at full volume"
        actions={<StateChip tone={waveState === 'LIVE' ? 'ok' : 'idle'}>{waveState}</StateChip>}
      >
        <Wave name={chosen} reading={measured} run={run} />
      </Panel>
      <div className={styles.columns}>
        <Panel
          title="Sounds"
          meta="Press a sound to play it"
          actions={
            <StateChip tone={typeof readings.all === 'object' ? 'ok' : 'idle'}>
              {typeof readings.all === 'object' ? 'LIVE' : 'UNKNOWN'}
            </StateChip>
          }
        >
          <DataTable
            label="Sounds"
            rows={SOUND_NAMES}
            rowKey={(name) => name}
            selectedKey={chosen}
            onSelect={(name) => press(name as SoundName)}
            rowProps={(name) => ({ 'data-testid': `play-${name}` })}
            columns={[
              { key: 'name', label: 'Sound', width: '160px', render: (name) => VOICES[name].label },
              { key: 'sign', label: 'What is seen with it', render: (name) => VOICES[name].sign },
              { key: 'length', label: 'Length', render: (name) => milliseconds(name) },
              { key: 'peak', label: 'Peak, dBFS', render: (name) => level(readings[name]) },
            ]}
          />
        </Panel>
        <Panel title="Output" actions={<StateChip tone="ok">LIVE</StateChip>}>
          <KeyValue
            rows={[
              ['Sound', output],
              ['Volume', `${Math.round(sound.volume * 100)}%`],
              ['All nine at once', decibels(readings.all)],
            ]}
          />
          <label className={styles.volume}>
            <span>Volume</span>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              value={Math.round(sound.volume * 100)}
              onChange={(event) => setVolume(Number(event.target.value) / 100)}
            />
          </label>
          <div>
            <Btn onClick={() => toggleMute()} aria-pressed={sound.muted} data-testid="mute">
              {sound.muted ? 'Turn sound on' : 'Mute'}
            </Btn>
          </div>
        </Panel>
      </div>
    </main>
  );
}
