import type { NamedAction } from '../../../actions/namedActions';
import { Tick, type Source } from '../../../components/deck';
import { Btn, Meta, StateChip } from '../../../components/kit/kit';
import type { Place } from './evidence';
import { FreshPanel } from './FreshPanel';
import { BANDS, RULES, type Risk } from './risk';
import styles from './RiskScore.module.css';

/** The sum as one bar with a piece for each reason, and every reason with its rule. */
export function RiskScore({ risk, source, onPlace }: { risk: Risk | null; source: Source; onPlace: NamedAction }) {
  const end = Math.max(100, risk?.score ?? 0);
  return (
    <FreshPanel title="Risk score" source={source} data-testid="g03-risk">
      {risk ? (
        <>
          <div className={styles.sum}>
            <span className={styles.number}>
              <Tick value={risk.score} label="Risk score" />
            </span>
            <StateChip tone={risk.tone}>{risk.word}</StateChip>
            <div className={styles.scale} aria-hidden="true">
              <div className={styles.bar}>
                {risk.reasons.map((reason) => (
                  <i key={reason.id} data-tone={reason.tone} style={{ width: `${(reason.points / end) * 100}%` }} />
                ))}
              </div>
              {BANDS.map((band) => (
                <span key={band.from} className={styles.band} style={{ left: `${(band.from / end) * 100}%` }}>
                  {band.from}
                </span>
              ))}
            </div>
          </div>
          <ul className={styles.reasons} aria-label="Reasons for the score">
            {risk.reasons.map((reason) => (
              <li key={reason.id} title={reason.rule}>
                <span className={styles.points} data-tone={reason.tone}>{`+${reason.points}`}</span>
                {reason.at ? (
                  <Btn variant="quiet" className={styles.go} action={onPlace} arg={placeName(reason.at)}>
                    {reason.text}
                  </Btn>
                ) : (
                  <span>{reason.text}</span>
                )}
                <Meta className={styles.rule}>{reason.rule}</Meta>
              </li>
            ))}
          </ul>
          <Meta>
            {`${risk.reasons.length} ${risk.reasons.length === 1 ? 'reason adds' : 'reasons add'} up to ${risk.score}`}
            <span className={styles.wide}>
              {BANDS.slice(1)
                .map((band) => `. From ${band.from}: ${band.word.toLowerCase()}`)
                .join('')}
            </span>
          </Meta>
          {risk.gaps.length ? <Meta>{`Not counted: ${risk.gaps.map(({ what, why }) => `${what}, ${why}`).join('; ')}.`}</Meta> : null}
        </>
      ) : (
        <>
          <p>What would count, once there is a change:</p>
          <ul className={styles.rules}>
            {RULES.map((rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </>
      )}
    </FreshPanel>
  );
}

/** A place as one word for a named action: "engine/sort.py:12". The number is the line of the diff, from 1. */
export const placeName = (at: Place) => `${at.path}:${at.line + 1}`;
