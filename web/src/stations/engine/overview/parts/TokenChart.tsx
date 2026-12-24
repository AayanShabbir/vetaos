import { useState } from 'react';
import { hueProps, Meta, Panel, Segments } from '../../../../components/kit/kit';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import { TOKEN_DAYS, tokensFor } from '../overviewSample';
import styles from '../TaskFirst.module.css';

type By = 'harness' | 'model';

export const hued = (harness: string, extra?: string) => {
  const props = hueProps(harness);
  return { ...props, className: `${props.className} ${extra ?? ''}` };
};

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** Stacked bars: one bar a day, split by harness or by model. */
export function TokenChart({ className }: { className?: string }) {
  const [by, setBy] = useState<By>('harness');
  const groups = new Map<string, { name: string; harness: string; days: number[] }>();
  for (const spec of HARNESS_SPECS) {
    const name = by === 'harness' ? spec.name : spec.model;
    const group = groups.get(name) ?? { name, harness: spec.id, days: TOKEN_DAYS.map(() => 0) };
    tokensFor(spec.id).forEach((value, day) => (group.days[day]! += value));
    groups.set(name, group);
  }
  const rows = [...groups.values()].sort((a, b) => sum(b.days) - sum(a.days));
  const totals = TOKEN_DAYS.map((_, day) => sum(rows.map((row) => row.days[day]!)));
  const peak = Math.max(1, ...totals);

  return (
    <Panel
      className={className}
      aria-label="Tokens per day"
      title="Tokens per day"
      meta={`Output, thousands · peak ${peak}k`}
      actions={
        <Segments<By>
          ariaLabel="Split tokens by"
          value={by}
          onSelect={setBy}
          options={[
            { value: 'harness', label: 'Harness' },
            { value: 'model', label: 'Model' },
          ]}
        />
      }
    >
      <div
        className={styles.bars}
        role="img"
        aria-label={`Output tokens per day by ${by}, ${TOKEN_DAYS[0]} to ${TOKEN_DAYS.at(-1)}, peak ${peak} thousand`}
      >
        {TOKEN_DAYS.map((day, index) => (
          <div key={day} className={styles.bar} title={`${day} · ${totals[index]}k`}>
            <div className={styles.track}>
              <div className={styles.stack} style={{ height: `${(totals[index]! / peak) * 100}%` }}>
                {rows.map((row) =>
                  row.days[index] ? (
                    <span key={row.name} {...hued(row.harness, styles.seg)} style={{ flexGrow: row.days[index] }} />
                  ) : null,
                )}
              </div>
            </div>
            <Meta>{day.slice(4)}</Meta>
          </div>
        ))}
      </div>
      <ul className={styles.legend}>
        {rows.map((row) => (
          <li key={row.name} {...hued(row.harness)}>
            <span className={styles.swatch} aria-hidden="true" />
            {row.name} <Meta>{`${sum(row.days)}k`}</Meta>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
