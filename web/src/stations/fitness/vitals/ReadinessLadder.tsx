import { Panel } from '../../../components/kit/kit';
import type { Readiness, Signal, SignalId, Source } from './contract';
import { NAMES, PARTS_NEEDED, earlierDays, shortDay } from './model';
import { SourceTag } from './marks';
import styles from './Vitals.module.css';

const RUNGS = Array.from({ length: 100 }, (_, i) => i);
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
  // When a part is missing the score can be out of fewer points. The stack still ends at the score.
  const scale = score !== null && points > 0 ? score / points : 0;
  const stack = parts.map((part, i) => {
    const from = parts.slice(i + 1).reduce((sum, p) => sum + p.points, 0) * scale;
    return { part, from, to: from + part.points * scale };
  });
  const agrees = score === null || (max > 0 && Math.abs(score - (points / max) * 100) <= 1);

  return (
    <Panel
      className={styles.ready}
      title="Readiness"
      aria-label="Readiness"
      actions={<SourceTag state={score === null ? 'unknown' : source.state} />}
    >
      {score === null ? (
        <NoScore readiness={readiness} signals={signals} source={source} needed={nightsNeeded} />
      ) : (
        <p className={styles.score}>
          <strong>{plain(score)}</strong> of 100
        </p>
      )}
      <div className={styles.bay}>
        <div className={styles.ruler} aria-hidden="true">
          {[0, 20, 40, 60, 80, 100].map((n) => (
            <span key={n} style={{ bottom: `${n}%` }} hidden={score !== null && Math.abs(n - score) < 4}>
              {n}
            </span>
          ))}
          {score !== null ? (
            <span className={styles.pointer} style={{ bottom: `${score}%` }}>
              {plain(score)}
            </span>
          ) : null}
        </div>
        <div className={styles.ladder} data-hero="" data-empty={score === null ? '' : undefined}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {RUNGS.map((n) => {
              const at = stack.findIndex((s) => n + 0.5 >= s.from && n + 0.5 < s.to);
              const lit = at >= 0 && score !== null;
              // Neighbouring parts differ in width as well, so the joints show without colour.
              const inset = lit && at % 2 === 1 ? 14 : 0;
              return (
                <rect
                  key={n}
                  x={inset}
                  width={100 - inset * 2}
                  y={99.2 - n}
                  height={0.6}
                  className={!lit ? styles.rungOff : stack[at]!.part.id === chosen ? styles.rungChosen : styles.rung}
                />
              );
            })}
          </svg>
          {score !== null ? <span className={styles.top} style={{ bottom: `${score}%` }} /> : null}
        </div>
        {score !== null && stack.length ? (
          <>
            <svg className={styles.leaders} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              {stack.map(({ part, from, to: end }, i) => {
                const label = ((i + 0.5) / stack.length) * 100;
                const middle = 100 - (from + end) / 2;
                return (
                  <path
                    key={part.id}
                    className={part.id === chosen ? styles.leaderChosen : styles.leader}
                    d={`M0 ${middle}H35L65 ${label}H100`}
                  />
                );
              })}
            </svg>
            <ol className={styles.parts} aria-label="What made the score">
              {stack.map(({ part }) => (
                <li key={part.id}>
                  <button
                    type="button"
                    className={styles.part}
                    aria-label={`${NAMES[part.id]}: ${plain(part.points)} of ${plain(part.max)} points. ${part.why}`}
                    aria-pressed={part.id === chosen}
                    onClick={() => onChoose(part.id)}
                  >
                    <span>{NAMES[part.id]}</span>
                    <span>
                      {plain(part.points)} of {plain(part.max)}
                    </span>
                    <span className={styles.partWhy}>{part.why}</span>
                  </button>
                </li>
              ))}
            </ol>
          </>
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
    </Panel>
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
