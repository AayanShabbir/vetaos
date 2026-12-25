import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { pressAction, type NamedAction } from '../../../actions/namedActions';
import { Panel, type Source } from '../../../components/deck';
import { Btn, Meta } from '../../../components/kit/kit';
import { measure, type Measured } from '../../../lab/sound/measure';
import { useMotionLevel } from '../../../motion';
import { settingsFacts } from '../../../settingsMetadata';
import { CEILING, play, readSound, setMuted, setVolume, SOUND_NAMES, useSound, VOICES, type SoundName } from '../../../sound';
import { Facts, Field, PaneLayout, Switch, useActions, useBox, useLocalSource, type PaneProps } from '../parts';
import styles from './Sound.module.css';

type Reading = Measured | 'failed' | undefined;

/** Measured once for the life of the page: the voices do not change. A failure is not kept, so it is tried again. */
const measured: Partial<Record<SoundName, Measured>> = {};

const isSound = (name: string): name is SoundName => SOUND_NAMES.some((known) => known === name);
const length = (name: SoundName) => `${Math.round(VOICES[name].length * 1000)} ms`;

/** Peak of a sound at this volume, in dBFS, or null when it was not measured or is silent. */
function peakAt(reading: Reading, volume: number): number | null {
  if (!reading || reading === 'failed' || volume === 0) return null;
  return reading.peakDb + 20 * Math.log10(volume);
}
const decibels = (value: number | null) => (value === null ? null : `${value.toFixed(1).replace('-', '−')} dB`);

function Wave({ reading, volume, run, seconds }: { reading: Reading; volume: number; run: number; seconds: number }) {
  const [ref, box] = useBox(400, 56);
  const { width, height } = box;
  const moving = useMotionLevel() !== 'still';
  const middle = height / 2;
  const reach = middle - 1;
  // The lanes end at the ceiling that no sound can pass at full volume.
  const path = useMemo(() => {
    if (!reading || reading === 'failed') return '';
    const count = Math.floor(width / 3);
    const { slices } = reading;
    return Array.from({ length: count }, (_, i) => {
      const part = slices.slice(Math.floor((i / count) * slices.length), Math.max(1, Math.floor(((i + 1) / count) * slices.length)));
      const high = Math.max(0, ...part.map(([, top]) => top)) * volume;
      const low = Math.min(0, ...part.map(([bottom]) => bottom)) * volume;
      return `M${i * 3 + 1} ${(middle - (high / CEILING) * reach - 0.5).toFixed(1)}V${(middle - (low / CEILING) * reach + 0.5).toFixed(1)}`;
    }).join('');
  }, [reading, width, volume, middle, reach]);
  return (
    <div ref={ref} className={styles.wave}>
      <svg width={width} height={height} aria-hidden="true">
        <path className={styles.edge} d={`M0 0.5H${width}M0 ${height - 0.5}H${width}`} />
        <path className={styles.zero} d={`M0 ${middle}H${width}`} />
        <path className={styles.trace} d={path} />
      </svg>
      {run > 0 && moving ? (
        <span key={run} className={styles.head} style={{ animationDuration: `${seconds}s` }} aria-hidden="true" />
      ) : null}
    </div>
  );
}

export function Sound({ note, ...pane }: PaneProps & { note: string }) {
  const local = useLocalSource();
  const sound = useSound();
  const [readings, setReadings] = useState<Partial<Record<SoundName, Measured | 'failed'>>>(() => ({ ...measured }));
  const [last, setLast] = useState<{ name: SoundName; run: number; heard: boolean } | null>(null);
  const canDraw = typeof OfflineAudioContext === 'function';

  useEffect(() => {
    if (!canDraw) return;
    let left = false;
    void (async () => {
      for (const name of SOUND_NAMES) {
        if (measured[name]) continue;
        const reading = await measure([name]).catch(() => 'failed' as const);
        if (reading !== 'failed') measured[name] = reading;
        if (left) return;
        setReadings((all) => ({ ...all, [name]: reading }));
      }
    })();
    return () => {
      left = true;
    };
  }, [canDraw]);

  const actions = useMemo(() => {
    const silent = sound.muted ? 'Sound is muted' : sound.volume === 0 ? 'The volume is at zero' : null;
    return {
      mute: { name: 'sound.mute', label: () => (sound.muted ? 'Turn sound on' : 'Mute'), run: () => setMuted(!sound.muted) },
      volume: {
        name: 'settings.sound.volume',
        label: (percent) => `Set the volume to ${percent}%`,
        blocked: (percent) => (/^\d{1,3}$/.test(percent) && Number(percent) <= 100 ? null : 'Say a number from 0 to 100'),
        run: (percent) => setVolume(Number(percent) / 100),
      },
      play: {
        name: 'settings.sound.play',
        label: (name) => (isSound(name) ? `Play ${VOICES[name].label}` : 'Play a sound'),
        blocked: (name) => (isSound(name) ? silent : 'No sound has that name'),
        run: (name) => {
          if (!isSound(name)) return;
          const heard = play(name);
          // The desk is awake, so it only turned down a second press that came too fast. The first one plays.
          if (!heard && readSound().awake) return;
          setLast((before) => ({ name, run: (before?.run ?? 0) + 1, heard }));
        },
      },
    } satisfies Record<string, NamedAction>;
  }, [sound.muted, sound.volume]);
  useActions(useMemo(() => Object.values(actions), [actions]));

  const percent = Math.round(sound.volume * 100);
  const level = sound.muted ? 0 : sound.volume;
  const peaks = SOUND_NAMES.map((name) => peakAt(readings[name], level)).filter((peak) => peak !== null);
  const failures = SOUND_NAMES.filter((name) => readings[name] === 'failed').length;
  const settled = SOUND_NAMES.every((name) => readings[name] !== undefined);
  const loudest = settled && peaks.length > 0 ? Math.max(...peaks) : null;
  const none = !canDraw || failures === SOUND_NAMES.length;
  const source: Source = none
    ? { state: 'unknown', asOf: null, reason: canDraw ? 'No sound could be measured' : 'This browser cannot draw a sound' }
    : failures > 0
      ? { ...local, reason: `${failures} of ${SOUND_NAMES.length} sounds could not be measured` }
      : local;

  return (
    <PaneLayout
      pane={pane}
      controlsSource={local}
      controls={
        <>
          <div className={styles.mixer} data-testid="settings-sound-mixer">
            <Field label="Volume" note={sound.muted ? 'Muted. The level is kept.' : 'For every sound together.'}>
              <span className={styles.fader}>
                <input
                  type="range"
                  aria-label="Volume"
                  data-testid="settings-sound-volume"
                  min={0}
                  max={100}
                  step={5}
                  value={percent}
                  aria-valuetext={`${percent}%${sound.muted ? ', muted' : ''}`}
                  style={{ '--level': `${percent}%` } as CSSProperties}
                  data-muted={sound.muted || undefined}
                  onChange={(event) => pressAction(actions.volume.name, event.currentTarget.value)}
                />
                <output>{percent}%</output>
              </span>
            </Field>
            <Switch label="Mute" on={sound.muted} action={actions.mute} testId="settings-sound-mute" />
          </div>
          <p className={styles.note} role="status">
            {last
              ? last.heard
                ? `Played ${VOICES[last.name].label}. Beside it on screen: ${VOICES[last.name].sign.toLowerCase()}.`
                : 'The browser gave no sound output.'
              : 'Play a lane to hear it. A sound never says something alone: a sign on screen goes with each.'}
          </p>
        </>
      }
      detail={
        <Panel
          title="Alerts"
          source={{ state: 'unknown', asOf: null, reason: note }}
          headingLevel={3}
          data-testid="settings-notifications-note"
        >
          <Facts
            testId="settings-notifications-rows"
            rowTestId="settings-notifications-row"
            rows={settingsFacts('notifications')}
          />
        </Panel>
      }
      hero={
        <Panel hero title="Every sound, at your volume" source={source}>
          <p className={styles.sum}>
            <strong>{sound.muted ? 'Muted' : percent === 0 ? 'Silent' : (decibels(loudest) ?? (none ? 'Not known' : 'Measuring'))}</strong>
            <span>
              {sound.muted || percent === 0
                ? 'No sound will play'
                : `the loudest peak of ${failures > 0 ? `the ${peaks.length} that were measured` : 'all nine'}. None can pass −18 dB. Each lane shows one whole sound`}
            </span>
          </p>
          <ol className={styles.lanes} data-testid="settings-sound-lanes" data-silent={level === 0 || undefined}>
            {SOUND_NAMES.map((name) => (
              <li key={name} data-on={last?.name === name || undefined}>
                <Btn action={actions.play} arg={name} data-testid={`settings-sound-play-${name}`} aria-label={`Play ${VOICES[name].label}`}>
                  <span aria-hidden="true">▷</span>
                </Btn>
                <span className={styles.laneName}>
                  <strong>{VOICES[name].label}</strong>
                  <Meta>{VOICES[name].sign}</Meta>
                </span>
                <Wave
                  reading={readings[name]}
                  volume={level}
                  seconds={VOICES[name].length}
                  run={last?.name === name && last.heard ? last.run : 0}
                />
                <span className={styles.figures}>
                  <span>{length(name)}</span>
                  <span>
                    {decibels(peakAt(readings[name], level)) ?? (level === 0 ? 'silent' : none || readings[name] === 'failed' ? 'not known' : '…')}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </Panel>
      }
    />
  );
}
