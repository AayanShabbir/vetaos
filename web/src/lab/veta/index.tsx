import { useEffect, useState } from 'react';
import { Btn } from '../../components/kit/kit';
import { VetaAvatar, VetaMark } from '../../veta/avatar/VetaAvatar';
import {
  angles,
  modules,
  states,
  title,
  type AvatarState,
  type ModuleId,
} from '../../veta/avatar/model';
import styles from './lab.module.css';

const glyphs = {
  offline: 'M5 4a7 7 0 1 0 10 0M10 1v8',
  idle: 'M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0M8 10h4',
  listening: 'M3 8v4m3-7v10m4-13v16m4-12v8m3-6v4',
  thinking: 'M2 10l8-8 8 8-8 8ZM7 10l3-3 3 3-3 3Z',
  speaking: 'M2 7h4l5-4v14l-5-4H2ZM14 7q3 3 0 6m2-9q6 6 0 12',
  alert: 'M10 2l8.5 15h-17ZM10 7v5m0 1.5v1.5',
};
function Slider({
  label,
  value,
  set,
  max = 100,
}: {
  label: string;
  value: number;
  set: (n: number) => void;
  max?: number;
}) {
  return (
    <label className={styles.slider}>
      {label}
      <output>
        {value}
        {max === 100 ? '%' : ''}
      </output>
      <input
        aria-label={label}
        type="range"
        min="0"
        max={max}
        value={value}
        onChange={(e) => set(e.target.valueAsNumber)}
      />
    </label>
  );
}

export default function VetaLab() {
  const [state, setState] = useState<AvatarState>('idle');
  const [active, setActive] = useState<ModuleId[]>([]);
  const [level, setLevel] = useState(62);
  const [calls, setCalls] = useState(3);
  const [wide, setWide] = useState(18),
    [round, setRound] = useState(24);
  const [reduce, setReduce] = useState(
    () => matchMedia('(prefers-reduced-motion: reduce)').matches,
  );
  const [reply, setReply] = useState('');
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduce(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  function select(s: AvatarState) {
    if (s === state) return;
    setState(s);
    setReply('');
    if (s === 'thinking' && !active.length) setActive(['life', 'school', 'engine']);
    if (s === 'offline' || state === 'thinking') setActive([]);
  }
  const running = state === 'thinking' && active.length ? calls : 0;
  const voice = state === 'speaking' || state === 'listening';
  return (
    <main className={styles.lab}>
      <header className={styles.head}>
        <VetaMark size={24} />
        <h1>Veta</h1>
        <span className={styles.path}>/</span>
        <span className={styles.path}>Avatar lab</span>
        <span className={styles.sample}>SAMPLE</span>
        <Btn
          role="switch"
          aria-checked={reduce}
          onClick={() => setReduce(!reduce)}
          className={styles.switch}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 14 14"
            fill="none"
            stroke="currentColor"
            aria-hidden="true"
          >
            <rect x=".5" y=".5" width="13" height="13" />
            {reduce && <path d="m3 7 3 3 5-6" strokeWidth="1.5" />}
          </svg>{' '}
          Reduced motion
        </Btn>
      </header>
      <section className={styles.stage} aria-label="Avatar sample">
        <div className={styles.rack}>
          <h2>State</h2>
          <div className={styles.choices}>
            {states.map((s) => (
              <Btn
                key={s}
                aria-pressed={state === s}
                className={styles.choice}
                onClick={() => select(s)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 20 20"
                  stroke="currentColor"
                  strokeWidth="1.35"
                  fill="none"
                  aria-hidden="true"
                >
                  <path d={glyphs[s]} />
                </svg>
                {title(s)}
                {s === state && <span aria-hidden="true">●</span>}
              </Btn>
            ))}
          </div>
          {voice && <Slider label="Level" value={level} set={setLevel} />}
          {state === 'speaking' && (
            <>
              <Slider label="Wide" value={wide} set={setWide} />
              <Slider label="Round" value={round} set={setRound} />
            </>
          )}
          {state === 'thinking' &&
            (active.length ? (
              <Slider label="Tool calls" value={calls} set={setCalls} max={12} />
            ) : (
              <p>Select a module to route calls.</p>
            ))}
        </div>
        <div className={styles.hero}>
          <VetaAvatar
            state={state}
            reducedMotion={reduce}
            level={voice ? level / 100 : undefined}
            modules={active}
            toolCalls={running}
            visemes={
              state === 'speaking'
                ? { open: level / 100, wide: wide / 100, round: round / 100 }
                : undefined
            }
          />
        </div>
        <div className={styles.rack}>
          <h2>
            Modules <span>{active.length} / 7</span>
          </h2>
          <div className={styles.choices}>
            {modules.map((m, i) => (
              <Btn
                className={styles.choice}
                key={m}
                aria-pressed={active.includes(m)}
                disabled={state === 'offline'}
                onClick={() =>
                  setActive(active.includes(m) ? active.filter((id) => id !== m) : [...active, m])
                }
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  aria-hidden="true"
                >
                  <path d="M6.6 3.9A7 7 0 1 1 3.8 6.8" opacity=".55" />
                  <path
                    d="M10 5V1"
                    strokeWidth="2"
                    transform={`rotate(${90 - angles[i]!} 10 10)`}
                  />
                </svg>
                {title(m)}
                {active.includes(m) && <span aria-hidden="true">✓</span>}
              </Btn>
            ))}
          </div>
        </div>
      </section>
      <form
        className={styles.chat}
        onSubmit={(e) => {
          e.preventDefault();
          const field = e.currentTarget.elements.namedItem('message') as HTMLInputElement;
          const q = field.value.trim();
          if (!q) return;
          const answer = /module|read/i.test(q)
            ? active.length
              ? 'Reading ' + active.map(title).join(', ') + '.'
              : 'No modules selected.'
            : /tool|call/i.test(q)
              ? `${running} running tool calls.`
              : /state|doing|status/i.test(q)
                ? 'Current state: ' + state + '.'
                : 'This local sample can answer about state, modules or tool calls.';
          setReply(q + ' / ' + answer);
          field.value = '';
        }}
      >
        {reply && <output>{reply}</output>}
        <div>
          <span aria-hidden="true">&gt;</span>
          <input
            name="message"
            aria-label="Ask about this sample"
            maxLength={120}
            placeholder="Ask about state or modules"
          />
          <Btn type="submit" aria-label="Ask Veta" className={styles.send}>
            <svg
              width="20"
              height="20"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <path d="M3 10h14m-6-6 6 6-6 6" />
            </svg>
          </Btn>
        </div>
      </form>
    </main>
  );
}
