import { Panel } from '../../../../components/deck';
import { Btn, KeyValue, Meta, Row, RowList } from '../../../../components/kit/kit';
import type { HarnessProvenance } from '../../../../data/engineProvenance';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import { HARNESS_SAMPLE, tokensFor } from '../overviewSample';
import { clockText, HOUR, runway, spanShort, type Runway } from '../overviewRuns';
import { LIMIT_PACE, SAMPLE, SAMPLE_NOW, SAMPLE_ZONE } from '../overviewStory';
import styles from './LimitsPanel.module.css';

type End = { tone: 'wait' | 'ok' | 'none'; mark: string; word: string };

function endOf(way: Runway, signedIn: boolean | undefined): End {
  if (signedIn === false) return { tone: 'none', mark: '×', word: 'signed out' };
  if (way.state === 'out') return { tone: 'wait', mark: '◆', word: clockText(way.at, SAMPLE_ZONE) };
  if (way.state === 'lasts') return { tone: 'ok', mark: '●', word: 'lasts' };
  return { tone: 'none', mark: '?', word: 'not known' };
}

function read(tool: HarnessProvenance) {
  const facts = HARNESS_SAMPLE[tool.id];
  const pace = LIMIT_PACE[tool.id];
  const way: Runway =
    facts && pace
      ? runway({ used: facts.used, limit: facts.limit, perHour: pace.perHour, now: SAMPLE_NOW, resetsAt: pace.resetsAt })
      : { state: 'unknown' };
  return { tool, facts, pace, way, end: endOf(way, facts?.signedIn) };
}

const AHEAD = 24 * HOUR;
const place = (time: number) => `${Math.min(100, Math.max(0, ((time - SAMPLE_NOW) / AHEAD) * 100)).toFixed(2)}%`;

/** The next 24 hours as a line: solid while the plan lasts, dashed after it starts again. */
function Ahead({ way, resetsAt }: { way: Runway; resetsAt: number }) {
  return (
    <svg className={styles.ahead} height="9" aria-hidden="true">
      <line className={styles.day} x1="0" x2="100%" y1="4.5" y2="4.5" />
      {way.state === 'unknown' ? null : (
        <line className={styles.lasts} x1="0" x2={place(way.state === 'out' ? way.at : resetsAt)} y1="4.5" y2="4.5" />
      )}
      {way.state === 'lasts' ? (
        <line className={styles.again} x1={place(resetsAt)} x2="100%" y1="4.5" y2="4.5" />
      ) : null}
      <rect className={styles.reset} x={place(resetsAt)} width="1" height="9" />
      {way.state === 'out' ? <rect className={styles.out} x={place(way.at)} width="3" height="9" /> : null}
    </svg>
  );
}

const ORDER: Record<Runway['state'], number> = { out: 0, lasts: 1, unknown: 2 };

/** The hour each plan runs out, the first one on top. A row also filters the screen by its tool. */
export function LimitsPanel({
  tools,
  tool,
  onTool,
  onFleet,
}: {
  tools: readonly HarnessProvenance[];
  tool: string | null;
  onTool: (id: string) => void;
  onFleet: (id: string) => void;
}) {
  const rows = tools.map(read).sort((a, b) => {
    const [x, y] = [a.way, b.way];
    if (x.state === 'out' && y.state === 'out') return x.at - y.at;
    return ORDER[x.state] - ORDER[y.state] || Number(a.end.mark === '×') - Number(b.end.mark === '×');
  });
  const first = rows[0]?.way.state === 'out' ? rows[0] : null;
  const chosen = rows.find((row) => row.tool.id === tool);
  return (
    <Panel title="Limits" source={SAMPLE} className={styles.panel}>
      <Meta>
        {first && first.way.state === 'out'
          ? `First out: ${first.tool.name}, in ${spanShort(first.way.at - SAMPLE_NOW)}`
          : 'No plan runs out before it resets'}
      </Meta>
      <RowList>
        {rows.map(({ tool: item, facts, pace, way, end }) => {
          const share = facts?.used == null ? null : Math.min(1, facts.used / facts.limit);
          return (
            <li key={item.id} className={styles.item} data-tone={end.tone}>
              <Row
                className={styles.row}
                data-testid={`fleet-card-${item.id}`}
                data-action="overview.filterTool"
                aria-pressed={item.id === tool}
                selected={item.id === tool}
                onClick={() => onTool(item.id)}
                title={item.name}
                trailing={
                  <span className={styles.end}>
                    <span className={styles.gauge} data-known={share !== null} aria-hidden="true">
                      {share === null ? null : <span style={{ width: `${(share * 100).toFixed(1)}%` }} />}
                    </span>
                    <span className="sr-only">
                      {share === null ? 'use not known, ' : `${Math.round(share * 100)}% used, `}
                      {end.tone === 'wait' ? 'runs out at ' : ''}
                    </span>
                    <span className={styles.word}>
                      <span aria-hidden="true">{end.mark}</span> {end.word}
                    </span>
                  </span>
                }
                meta={
                  <span>
                    {facts?.used == null ? `? of ${facts?.limit ?? '?'} calls` : `${facts.used} of ${facts.limit} calls`}
                    {` · ${pace?.perHour == null ? 'no rate' : `${pace.perHour}/h`}`}
                    {pace ? ` · resets ${clockText(pace.resetsAt, SAMPLE_ZONE)}` : ''}
                    {pace ? <Ahead way={way} resetsAt={pace.resetsAt} /> : null}
                  </span>
                }
              />
            </li>
          );
        })}
      </RowList>
      <div className={styles.scale} aria-hidden="true">
        {[0, 6, 12, 18, 24].map((hours) => (
          <span key={hours}>{hours ? clockText(SAMPLE_NOW + hours * HOUR, SAMPLE_ZONE) : 'now'}</span>
        ))}
      </div>
      {chosen ? (
        <div className={styles.detail} role="region" aria-label={`${chosen.tool.name} detail`}>
          <KeyValue
            rows={[
              ['Model', HARNESS_SPECS.find((spec) => spec.id === chosen.tool.id)?.model ?? 'Not known'],
              ['Machine', chosen.facts?.machine ?? 'Not known'],
              ['Login', chosen.facts ? (chosen.facts.signedIn ? 'Signed in' : 'Signed out') : 'Not known'],
              ['Tokens today', chosen.facts ? `${tokensFor(chosen.tool.id).at(-1)}k` : 'Not known'],
              ['Context', chosen.tool.sampleContextPct || 'Not known'],
              ['Last run', chosen.facts?.lastRun ?? 'Not known'],
              ['Last error', chosen.facts ? (chosen.facts.lastError ?? 'None') : 'Not known'],
            ]}
          />
          <Btn onClick={() => onFleet(chosen.tool.id)}>Open in Fleet</Btn>
        </div>
      ) : null}
    </Panel>
  );
}
