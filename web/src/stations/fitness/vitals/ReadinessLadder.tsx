import type { CSSProperties } from 'react';
import type { Readiness, Signal, SignalId, Source } from './contract';
import { NAMES, PARTS_NEEDED, earlierDays, shortDay } from './model';
import { Frame } from './Frame';
import styles from './Vitals.module.css';

const plain = (n: number) => String(Number(n.toFixed(1)));

/** Every rung is one point of the score. The parts stack up from 0 with the first part on top, so the top lit rung is the score. */
export function ReadinessLadder({
  readiness,
  signals,
  nightsNeeded,
  source,
  chosen,
  onChoose,
}: {
  readiness: Readiness;
  signals: readonly Signal[];
  nightsNeeded: number;
  source: Source;
  chosen: SignalId;
  onChoose: (id: SignalId) => void;
}) {
  const { score, parts, missing } = readiness;
  const points = parts.reduce((sum, p) => sum + p.points, 0);
  const max = parts.reduce((sum, p) => sum + p.max, 0);
  const agrees = score === null || (max > 0 && Math.abs(score - (points / max) * 100) <= 1);

  return (
    <Frame
      className={styles.ready}
      title="Readiness"
      aria-label="Readiness"
      hero
      source={source}
      missing={score === null ? 'The score is not known' : null}
    >
      {score === null ? (
        <NoScore readiness={readiness} signals={signals} source={source} needed={nightsNeeded} />
      ) : (
        <p className={styles.score}>
          <strong>{plain(score)}</strong> of 100
        </p>
      )}
      <div className={styles.bay}>
        {score !== null && parts.length ? (
          <ol className={styles.parts} aria-label="What made the score">
            {parts.map((part) => (
              <li key={part.id}>
                <button
                  type="button"
                  className={styles.part}
                  aria-label={`${NAMES[part.id]}: ${plain(part.points)} of ${plain(part.max)} points. ${part.why}`}
                  aria-pressed={part.id === chosen}
                  onClick={() => onChoose(part.id)}
                  style={{ '--part': `${part.max > 0 ? Math.min(100, (part.points / part.max) * 100) : 0}%` } as CSSProperties}
                >
                  <span>{NAMES[part.id]}</span>
                  <span>
                    {plain(part.points)} of {plain(part.max)}
                  </span>
                  <span className={styles.partBar} aria-hidden="true" />
                  <span className={styles.partWhy}>{part.why}</span>
                </button>
              </li>
            ))}
          </ol>
        ) : null}
        {score === null && missing.length ? (
          <div className={styles.waits}>
            <h3>Waits for</h3>
            <ul>
              {signals
                .filter((s) => missing.includes(s.id))
                .map((s) => (
                  <li key={s.id}>
                    {NAMES[s.id]}
                    <span className={styles.waitFor}>{waitText(s, nightsNeeded)}</span>
                  </li>
                ))}
            </ul>
          </div>
        ) : null}
      </div>
      {score !== null ? (
        <div className={styles.missing}>
          <p>
            {missing.length
              ? `Missing from the score: ${missing.map((id) => NAMES[id]).join(', ')}.`
              : 'Nothing is missing from the score.'}
          </p>
          {!parts.length ? <p>The file does not say what made this score.</p> : null}
          {parts.length && agrees && max !== 100 ? (
            <p>
              The parts give {plain(points)} of {plain(max)} points. That is {plain(score)} of 100.
            </p>
          ) : null}
          {parts.length && !agrees ? (
            <p>
              The parts add up to {plain(points)} of {plain(max)}. That does not match the score.
            </p>
          ) : null}
        </div>
      ) : null}
    </Frame>
  );
}

/** What a missing part waits for. Never a count of 0 for something that could not be read. */
function waitText(signal: Signal, needed: number): string {
  if (signal.broken) return signal.latest ? 'some days could not be read' : 'could not be read';
  const days = earlierDays(signal);
  if (days === null) return 'no readings';
  return days < needed ? `${days} of ${needed} earlier nights` : `last value ${shortDay(signal.latest!.day)}`;
}

function NoScore({
  readiness: { parts, missing, readable },
  signals,
  source,
  needed,
}: {
  readiness: Readiness;
  signals: readonly Signal[];
  source: Source;
  needed: number;
}) {
  if (!readable) return <p className={styles.noScore}>Unknown. The score in the file could not be read.</p>;
  if (source.state === 'stale') {
    return <p className={styles.noScore}>No score for today. {source.reason ?? 'The readings are old.'}</p>;
  }
  // The score comes with the second part that has enough nights, so the count is that of the part that is second.
  const nights = signals
    .filter((s) => missing.includes(s.id) && !s.broken)
    .map(earlierDays)
    .filter((days) => days !== null && days < needed)
    .sort((a, b) => b! - a!)[PARTS_NEEDED - 1 - parts.length];
  if (nights == null) {
    return (
      <p className={styles.noScore}>
        {missing.length
          ? `Unknown. The score needs ${PARTS_NEEDED} parts, and ${parts.length} can be judged now.`
          : 'Unknown. The file gives no score and does not say why.'}
      </p>
    );
  }
  return (
    <div className={styles.noScore}>
      <p>
        <strong>Not enough nights yet</strong>
      </p>
      <span className={styles.nights} aria-hidden="true">
        {Array.from({ length: needed }, (_, i) => (
          <i key={i} data-on={i < nights ? '' : undefined} />
        ))}
      </span>
      <p>
        {nights} of {needed} nights to hold the last one against. {needed - nights} more needed.
      </p>
    </div>
  );
}
