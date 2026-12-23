import { ActionButton } from '../../../../actions/ActionButton';
import { HarnessSprite } from '../../../../components/HarnessSprite';
import { selectRunAction } from '../mapActions';
import { findRun, MAP_TOOLS, RUN_WORD, sinceLabel, toolState, useMap } from '../mapStore';
import styles from '../EngineMapView.module.css';

const HOUR = 3_600_000;
const SPAN_BEFORE = 4 * HOUR;
const SPAN_AFTER = HOUR / 3;

const clock = (time: number) =>
  new Date(time).toLocaleTimeString('en-US', { hour: 'numeric' });

export function DayStrip({ now }: { now: number }) {
  const map = useMap();
  const start = now - SPAN_BEFORE;
  const total = SPAN_BEFORE + SPAN_AFTER;
  const percent = (time: number) => (Math.min(1, Math.max(0, (time - start) / total)) * 100);
  const hours: number[] = [];
  for (let t = Math.ceil(start / HOUR) * HOUR; t < now - HOUR / 2; t += HOUR) hours.push(t);
  const shown = map.runs.filter((run) => (run.endedAt ?? now) > start);
  const lane = (tool: string) => MAP_TOOLS.findIndex((item) => item.id === tool);

  return (
    <section id="map-timeline" className={`${styles.panel} ${styles.strip}`} data-side="bottom" aria-label="Last four hours">
      <div className={styles.laneNames}>
        {MAP_TOOLS.map((tool) => (
          <span key={tool.id}>
            <span className={styles.laneCharacter}>
              <HarnessSprite harnessId={tool.id} state={toolState(map, tool.id)} size={24} />
            </span>
            {tool.name}
          </span>
        ))}
      </div>
      <div className={styles.lanes}>
        {hours.map((hour) => (
          <span key={hour} className={styles.hour} style={{ left: `${percent(hour)}%` }}>
            {clock(hour)}
          </span>
        ))}
        <span className={styles.nowLine} style={{ left: `${percent(now)}%` }}>
          Now
        </span>
        {shown.map((run) => {
          // From the edge of one bar to the edge of the other, so no line runs through a title.
          const parent = run.parent ? findRun(map, run.parent) : undefined;
          if (!parent || run.startedAt < start) return null;
          const a = lane(parent.tool);
          const b = lane(run.tool);
          return (
            <span
              key={`link-${run.id}`}
              className={styles.link}
              style={{
                left: `${percent(run.startedAt)}%`,
                top: `calc(${Math.min(a, b)} * var(--lane) + var(--lane) / 2 + 13px)`,
                height: `calc(${Math.abs(a - b)} * var(--lane) - 26px)`,
              }}
            />
          );
        })}
        {shown.map((run) => {
          const end = run.endedAt ?? now;
          return (
            <ActionButton
              key={run.id}
              action={selectRunAction}
              arg={run.id}
              className={styles.bar}
              data-state={run.state}
              aria-pressed={run.id === map.selectedRunId}
              aria-label={`${run.title}, ${RUN_WORD[run.state]}, ${sinceLabel(run.startedAt, end)}`}
              title={`${run.title} · ${RUN_WORD[run.state]}`}
              style={{
                left: `${percent(run.startedAt)}%`,
                width: `${percent(end) - percent(run.startedAt)}%`,
                top: `calc(${lane(run.tool)} * var(--lane) + 3px)`,
              }}
            >
              <span>{run.title}</span>
            </ActionButton>
          );
        })}
      </div>
    </section>
  );
}
