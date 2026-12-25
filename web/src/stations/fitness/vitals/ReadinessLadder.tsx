import { Panel } from '../../../components/kit/kit';
import type { Readiness, Signal, SignalId, SourceState } from './contract';
import { NAMES, TREND_DAYS, addDays } from './model';
import { SourceTag } from './marks';
import styles from './Vitals.module.css';

const RUNGS = Array.from({ length: 100 }, (_, i) => i);
const plain = (n: number) => String(Number(n.toFixed(1)));

/** Every rung is one point. The parts stack up from 0 with the first part on top, so the top lit rung is the score. */
export function ReadinessLadder({
  readiness,
  sleep,
  to,
  nightsNeeded,
  source,
  chosen,
  onChoose,
}: {
  readiness: Readiness;
  sleep: Signal;
  to: string;
  nightsNeeded: number;
  source: SourceState;
  chosen: SignalId;
  onChoose: (id: SignalId) => void;
}) {
  const { score, parts, missing, readable } = readiness;
  const points = parts.reduce((sum, p) => sum + p.points, 0);
  const max = parts.reduce((sum, p) => sum + p.max, 0);
  // When a part is missing the score can be out of fewer points. The stack still ends at the score.
  const scale = score !== null && points > 0 ? score / points : 0;
  const stack = parts.map((part, i) => {
    const from = parts.slice(i + 1).reduce((sum, p) => sum + p.points, 0) * scale;
    return { part, from, to: from + part.points * scale };
  });
  const agrees =
    score === null || Math.abs(score - points) <= 1 || (max > 0 && Math.abs(score - (points / max) * 100) <= 1);

  return (
    <Panel
      className={styles.ready}
      title="Readiness"
      aria-label="Readiness"
      actions={<SourceTag state={score === null ? 'unknown' : source} />}
    >
      {score === null ? (
        <NoScore readable={readable} sleep={sleep} to={to} needed={nightsNeeded} />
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
                    <span className={styles.partPoints}>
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
              {missing.map((id) => (
                <li key={id}>{NAMES[id]}</li>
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

function NoScore({
  readable,
  sleep,
  to,
  needed,
}: {
  readable: boolean;
  sleep: Signal;
  to: string;
  needed: number;
}) {
  if (!readable) return <p className={styles.noScore}>Unknown. The score in the file could not be read.</p>;
  const since = addDays(to, 1 - TREND_DAYS);
  const nights = sleep.series.filter((p) => p.day >= since).length;
  if (nights >= needed) {
    return (
      <p className={styles.noScore}>
        Unknown. The file holds {nights} nights but gives no score.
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
        {nights} of {needed} nights in the last {TREND_DAYS} days. {needed - nights} more needed.
      </p>
    </div>
  );
}
