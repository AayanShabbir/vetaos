import type { CSSProperties } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Panel, Tick, type Source } from '../../../components/deck';
import { Meta } from '../../../components/kit/kit';
import { ageBins, ageOf, type Note, type VaultIndex } from '../vault';
import { Mark } from './Mark';
import { NoteList } from './NoteList';
import styles from './parts.module.css';

const STEP = 30;
const BINS = 24;
const HIGH = 40;

/** Notes by the age of their last check, with the limit as a handle under the bars. */
function AgeProfile({
  index,
  limit,
  onLimit,
}: {
  index: VaultIndex;
  limit: number;
  onLimit: (days: number) => void;
}) {
  const { bins, undated } = ageBins(index, STEP, BINS);
  const top = Math.max(1, ...bins);
  const bar = (from: number, to: number) =>
    bins
      .slice(from, to)
      .map((count, i) => {
        const high = count ? Math.max(1, Math.round((count / top) * HIGH)) : 0;
        return high ? `M${(from + i) * 10 + 1} ${HIGH - high}h8v${high}h-8z` : '';
      })
      .join('');
  const cut = Math.round(limit / STEP);
  return (
    <div className={styles.profile} style={{ '--cut': cut / BINS } as CSSProperties}>
      <svg viewBox={`0 0 ${BINS * 10} ${HIGH}`} preserveAspectRatio="none" aria-hidden="true">
        <path className={styles.fresh} d={bar(0, cut)} />
        <path className={styles.old} d={bar(cut, BINS)} />
      </svg>
      <input
        type="range"
        min={STEP}
        max={STEP * (BINS - 1)}
        step={STEP}
        value={limit}
        aria-label="Days until a note needs a check"
        aria-valuetext={`${limit} days`}
        data-testid="knowledge-stale-limit"
        onChange={(event) => onLimit(Number(event.target.value))}
      />
      <div className={styles.ends}>
        <span>today</span>
        <span>limit {limit} days</span>
        <span>2 y</span>
      </div>
      {undated ? (
        <Meta>{undated.toLocaleString('en-US')} without a check date, not counted</Meta>
      ) : null}
    </div>
  );
}

export function StalePanel({
  index,
  source,
  stale,
  limit,
  onLimit,
  open,
  chosen,
}: {
  index: VaultIndex;
  source: Source;
  stale: readonly Note[];
  limit: number;
  onLimit: (days: number) => void;
  open: NamedAction;
  chosen: string | null;
}) {
  return (
    <Panel
      title="To check again"
      source={source}
      className={styles.tall}
      data-testid="knowledge-stale"
    >
      <div className={styles.figureLine}>
        <span className={styles.figure}>
          <Tick
            value={index.undated === index.vault.notes.length ? null : stale.length}
            label="Notes to check again"
          />
        </span>
        <Meta>of {index.vault.notes.length.toLocaleString('en-US')} notes, most used first</Meta>
      </div>
      <AgeProfile index={index} limit={limit} onLimit={onLimit} />
      <NoteList
        label="Notes to check again"
        via="stale"
        action={open}
        chosen={chosen}
        rows={stale.map((note) => ({
          id: note.id,
          title: note.title,
          mark: <Mark kind={note.kind === 'decision' ? 'decision' : 'stale'} stale />,
          meta: `${ageOf(note, index.vault.today)}d`,
        }))}
      />
    </Panel>
  );
}

export function OrphanPanel({
  index,
  source,
  limit,
  open,
  chosen,
}: {
  index: VaultIndex;
  source: Source;
  limit: number;
  open: NamedAction;
  chosen: string | null;
}) {
  return (
    <Panel
      title={`No links · ${index.orphans.length}`}
      source={source}
      className={styles.half}
      data-testid="knowledge-orphans"
    >
      {index.orphans.length ? (
        <NoteList
          label="Notes without links"
          via="orphan"
          action={open}
          chosen={chosen}
          rows={index.orphans.map((note) => {
            const age = ageOf(note, index.vault.today);
            return {
              id: note.id,
              title: note.title,
              mark: <Mark kind="loose" stale={age !== null && age > limit} />,
              meta: age === null ? 'no date' : `${age}d`,
            };
          })}
        />
      ) : (
        <Meta>Every note has at least one link.</Meta>
      )}
    </Panel>
  );
}
