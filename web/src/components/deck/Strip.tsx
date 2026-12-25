import { Frame } from './Frame';
import { NOT_KNOWN } from './format';
import { useWidth } from './hooks';
import { TONE_COLOR, type DeckTone } from './types';
import styles from './Strip.module.css';

export interface StripMoment {
  /** When, in words the reader knows: "14:05", "Mon". */
  at: string;
  /** Null when nothing was recorded. */
  tone: DeckTone | null;
}

const WORDS: Record<DeckTone, string> = {
  ok: 'healthy',
  run: 'running',
  wait: 'waits for you',
  fail: 'failed',
  idle: 'idle',
};

const HEIGHT = 16;
const SMALLEST = 3;
const LARGEST = 16;

// Each state has its own shape: half, full, broken in two, full without a gap, a line at the foot.
function cell(tone: DeckTone | null, x: number, size: number): string {
  const wide = size - 1;
  switch (tone) {
    case 'ok':
      return `M${x} 8h${wide}v8h-${wide}z`;
    case 'run':
      return `M${x} 0h${wide}v16h-${wide}z`;
    case 'wait':
      return `M${x} 0h${wide}v4h-${wide}zM${x} 6h${wide}v10h-${wide}z`;
    case 'fail':
      return `M${x} 0h${size}v16h-${size}z`;
    case 'idle':
      return `M${x} 14h${wide}v2h-${wide}z`;
    case null:
      return `M${x} 8h1v1h-1z`;
  }
}

/** Runs of the same state, for the version in words. */
export function stripRuns(moments: readonly StripMoment[]) {
  const runs: Array<{ tone: DeckTone | null; from: string; to: string; count: number }> = [];
  for (const { tone, at } of moments) {
    const last = runs[runs.length - 1];
    if (last && last.tone === tone) {
      last.to = at;
      last.count += 1;
    } else runs.push({ tone, from: at, to: at, count: 1 });
  }
  return runs;
}

/** What state something was in, moment by moment, the newest at the right. */
export function Strip({
  label,
  moments,
  words,
}: {
  label: string;
  moments: readonly StripMoment[];
  words?: Partial<Record<DeckTone, string>>;
}) {
  const [ref, width] = useWidth<HTMLDivElement>(160);
  const say = { ...WORDS, ...words };
  const size = Math.min(
    LARGEST,
    Math.max(SMALLEST, Math.floor(width / Math.max(1, moments.length))),
  );
  const shown = moments.slice(-Math.floor(width / size));
  const now = moments[moments.length - 1]?.tone ?? null;
  const tones = [...new Set(shown.map((moment) => moment.tone))];
  return (
    <Frame
      label={label}
      signal={now === null ? undefined : { tone: now, word: say[now] }}
      value={now === null ? <span className={styles.unknown}>{NOT_KNOWN}</span> : undefined}
      text={
        <ul>
          {stripRuns(moments).map((run, index) => (
            <li key={index}>
              {run.from === run.to ? run.from : `${run.from} to ${run.to}`}:{' '}
              {run.tone === null ? NOT_KNOWN : say[run.tone]}
            </li>
          ))}
        </ul>
      }
    >
      <div ref={ref} aria-hidden="true">
        <svg className={styles.strip} width={width} height={HEIGHT + 4}>
          {tones.map((tone) => (
            <path
              key={tone ?? 'gap'}
              fill={tone === null ? 'var(--border-hairline-strong)' : TONE_COLOR[tone]}
              d={shown.map((m, i) => (m.tone === tone ? cell(tone, i * size, size) : '')).join('')}
            />
          ))}
          <path
            className={styles.base}
            d={`M0 ${HEIGHT + 2.5}h${Math.max(size, shown.length * size) - 1}`}
          />
        </svg>
        <div className={styles.ends} style={{ width: Math.max(96, shown.length * size) }}>
          <span>{shown[0]?.at}</span>
          {shown.length < moments.length ? (
            <span>
              {shown.length} of {moments.length}
            </span>
          ) : null}
          <span>{shown.length > 1 ? shown[shown.length - 1]?.at : null}</span>
        </div>
      </div>
    </Frame>
  );
}
