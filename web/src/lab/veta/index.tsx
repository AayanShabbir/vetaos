import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Btn, KeyValue, Meta, Panel, SectionTitle, Segments } from '../../components/kit/kit';
import {
  MODULES,
  STATES,
  useSystemReducedMotion,
  VetaAvatar,
  VetaMark,
  type ModuleId,
  type VetaState,
  type VetaStats,
} from '../../veta/avatar';
import { asLevel, asNumber, asReads, asState } from './query';
import styles from './lab.module.css';

const STATE_OPTIONS = (Object.keys(STATES) as VetaState[]).map((value) => ({ value, label: STATES[value].word }));
const SAMPLE_READS: ModuleId[] = ['money', 'engine', 'school'];
const MOUTH = ['open', 'wide', 'round'] as const;

/** A made-up voice for this page only: syllables of uneven length with pauses. Marked SAMPLE wherever it is shown. */
function sampleVoice(t: number) {
  const syllable = Math.max(0, Math.sin(t * 13 + Math.sin(t * 2.3) * 2));
  const phrase = Math.sin(t * 0.9) > -0.75 ? 1 : 0;
  const level = phrase * syllable * (0.55 + 0.4 * Math.sin(t * 1.7) ** 2);
  const vowel = 0.5 + 0.5 * Math.sin(t * 4.1 + Math.sin(t * 1.3) * 3);
  return { level, visemes: { open: level * 0.85, wide: level * vowel * 0.8, round: level * (1 - vowel) * 0.9 } };
}

/** /lab/veta?state=thinking&level=0.6&calls=3&reads=money,engine&motion=reduced&voice=off */
export default function VetaLab() {
  const [query] = useSearchParams();
  const [state, setState] = useState<VetaState>(asState(query.get('state')));
  const [level, setLevel] = useState(asLevel(query.get('level'), 0.6));
  const [voice, setVoice] = useState(query.get('voice') !== 'off');
  const [mouth, setMouth] = useState({ open: 0.5, wide: 0.3, round: 0 });
  const [calls, setCalls] = useState(Math.floor(asNumber(query.get('calls'), 3, 0, 12)));
  const [reads, setReads] = useState<readonly ModuleId[]>(asReads(query.get('reads'), SAMPLE_READS));
  // The button can only ask for less motion. When the system asks for less, it says so and cannot be pressed.
  const system = useSystemReducedMotion();
  const [asked, setAsked] = useState(query.get('motion') === 'reduced');
  const reduced = system || asked;
  const [dock, setDock] = useState(query.get('size') === 'dock');
  const [sample, setSample] = useState(() => sampleVoice(0));
  const [readStats, setReadStats] = useState<(() => VetaStats | null) | null>(null);
  const [stats, setStats] = useState<VetaStats | null>(null);

  const talks = state === 'speaking' || state === 'listening';
  useEffect(() => {
    if (!voice || !talks) return;
    const started = performance.now();
    const timer = setInterval(() => setSample(sampleVoice((performance.now() - started) / 1000)), 33);
    return () => clearInterval(timer);
  }, [talks, voice]);
  useEffect(() => {
    if (!readStats) return;
    const timer = setInterval(() => setStats(readStats()), 1000);
    return () => clearInterval(timer);
  }, [readStats]);

  const toggle = (id: ModuleId) => setReads((now) => (now.includes(id) ? now.filter((m) => m !== id) : [...now, id]));
  // Tool calls and reads belong to thinking; the other states show none.
  const works = state === 'thinking';
  return (
    <main className={styles.page}>
      <div className={styles.hero} data-size={dock ? 'dock' : 'page'}>
        <VetaAvatar
          state={state}
          level={voice ? sample.level : level}
          visemes={voice ? sample.visemes : mouth}
          modules={works ? reads : []}
          toolCalls={works ? calls : 0}
          freshness="SAMPLE"
          reducedMotion={reduced}
          onScene={(read) => setReadStats(() => read)}
        />
      </div>
      <Panel
        className={styles.controls}
        title={
          <span className={styles.name}>
            <VetaMark modules={works ? reads : []} /> Veta
          </span>
        }
        meta="SAMPLE"
      >
        <SectionTitle>State</SectionTitle>
        <div className={styles.group}>
          <Segments ariaLabel="State" options={STATE_OPTIONS.slice(0, 3)} value={state} onSelect={setState} />
          <Segments ariaLabel="State, more" options={STATE_OPTIONS.slice(3)} value={state} onSelect={setState} />
        </div>
        <SectionTitle>Voice</SectionTitle>
        <div className={styles.group}>
          <Btn aria-pressed={voice} variant={voice ? 'chosen' : 'outline'} onClick={() => setVoice((on) => !on)}>
            {voice ? 'Sample voice is on' : 'Sample voice is off'}
          </Btn>
          <Slider label="Level" value={voice ? sample.level : level} disabled={voice} onChange={setLevel} />
          {MOUTH.map((key) => (
            <Slider
              key={key}
              label={`Mouth ${key}`}
              value={voice ? sample.visemes[key] : mouth[key]}
              disabled={voice}
              onChange={(value) => setMouth((now) => ({ ...now, [key]: value }))}
            />
          ))}
        </div>
        <SectionTitle>Thinking reads</SectionTitle>
        <div className={styles.modules} role="group" aria-label="Modules">
          {MODULES.map(({ id, label }) => (
            <Btn key={id} aria-pressed={reads.includes(id)} variant={reads.includes(id) ? 'chosen' : 'outline'} onClick={() => toggle(id)}>
              {label}
            </Btn>
          ))}
        </div>
        <div className={styles.row}>
          <Meta>Tool calls</Meta>
          <Btn icon aria-label="One call less" onClick={() => setCalls((n) => Math.max(0, n - 1))}>
            −
          </Btn>
          <output>{calls}</output>
          <Btn icon aria-label="One call more" onClick={() => setCalls((n) => Math.min(12, n + 1))}>
            +
          </Btn>
        </div>
        <SectionTitle>Motion</SectionTitle>
        <Btn aria-pressed={reduced} variant={reduced ? 'chosen' : 'outline'} disabled={system} onClick={() => setAsked((on) => !on)}>
          {system ? 'Reduced motion: set by the system' : reduced ? 'Reduced motion is on' : 'Reduced motion is off'}
        </Btn>
        <SectionTitle>Size</SectionTitle>
        <Segments
          ariaLabel="Size"
          options={[
            { value: 'page', label: 'Page' },
            { value: 'dock', label: 'Dock, 380 px' },
          ]}
          value={dock ? 'dock' : 'page'}
          onSelect={(value) => setDock(value === 'dock')}
        />
        <SectionTitle>Icon</SectionTitle>
        <div className={styles.row}>
          <VetaMark />
          <VetaMark size={24} modules={reads} />
          <VetaMark size={48} modules={reads} title="Veta" />
        </div>
        <SectionTitle>Cost of one frame</SectionTitle>
        <KeyValue
          rows={
            stats
              ? [
                  ['Level', stats.level === 'dock' ? 'Dock' : 'Page'],
                  ['Draw calls', stats.drawCalls],
                  ['Triangles', stats.triangles.toLocaleString('en-US')],
                  ['Bits', stats.bits.toLocaleString('en-US')],
                  ['Hair strands', stats.strands.toLocaleString('en-US')],
                  ['GPU memory', `${(stats.gpuBytes / 1e6).toFixed(1)} MB`],
                ]
              : [['Frame', 'Not measured']]
          }
        />
      </Panel>
    </main>
  );
}

function Slider({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className={styles.slider}>
      <span>{label}</span>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      <output>{value.toFixed(2)}</output>
    </label>
  );
}
