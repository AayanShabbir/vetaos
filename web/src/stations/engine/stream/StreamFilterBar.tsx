import { pressAction } from '../../../actions/namedActions';
import { whole } from '../../../components/deck';
import { Btn, SearchField, Segments } from '../../../components/kit/kit';
import type { StreamActions } from './EngineStreamView';
import { KIND_MARK, KINDS, type LineKind } from './lines';
import { isAny, pickedPlaces, type StreamState } from './streamStore';
import styles from './Stream.module.css';

export const SEARCH_ID = 'stream-search';

const options = (kinds: readonly LineKind[]) => kinds.map((kind) => ({ value: kind, label: `${KIND_MARK[kind]} ${kind}` }));
/** Only the types that a feed can hold: no button that never finds a line. */
const KIND_OPTIONS = {
  sample: options(KINDS.filter((kind) => kind !== 'state')),
  ledger: options(['call', 'done', 'failed', 'state']),
};

/** Sits between the waterfall and the log because it changes both. */
export function StreamFilterBar({
  state,
  actions,
  said,
  onSearch,
}: {
  state: StreamState;
  actions: StreamActions;
  said: string;
  onSearch: (text: string) => void;
}) {
  const { question, hits, until, names, chosen, filter, feed, loading } = state;
  const kinds = new Set([...(question.kinds ?? [])].map((kind) => KINDS[kind]!));
  const [first, end] = pickedPlaces(state);
  const some = end - first;
  return (
    <div className={styles.filter} role="search" aria-label="Filter the lines">
      <SearchField
        id={SEARCH_ID}
        label="Search text, tool or run"
        placeholder="Search text, tool or run  /"
        value={question.text}
        data-testid="stream-search"
        onChange={(event) => onSearch(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !question.text) return;
          // The first Escape empties the field. The next one is the shell's.
          event.preventDefault();
          event.stopPropagation();
          onSearch('');
        }}
      />
      <Segments
        ariaLabel="Type of line"
        options={KIND_OPTIONS[feed]}
        value={kinds}
        onSelect={(kind) => pressAction(actions.kind.name, kind)}
      />
      {[...(question.tools ?? [])].map((tool) => (
        <Btn key={`tool-${tool}`} action={actions.byTool} arg={names.tools[tool]} aria-label={`Leave out the tool filter ${names.tools[tool]}`}>
          {names.tools[tool]} <span aria-hidden="true">×</span>
        </Btn>
      ))}
      {[...(question.runs ?? [])].map((run) => (
        <Btn key={`run-${run}`} action={actions.byRun} arg={names.runs[run]?.name} aria-label={`Leave out the run filter ${names.runs[run]?.name}`}>
          {names.runs[run]?.name} <span aria-hidden="true">×</span>
        </Btn>
      ))}
      {isAny(question) ? null : (
        <Btn variant="quiet" action={actions.clear} data-testid="stream-clear">
          Clear
        </Btn>
      )}
      <span className={styles.matches} role="status" data-testid="stream-matches">
        {loading ? 'Reading the lines' : isAny(question) ? `${whole(until)} lines, no filter` : `${whole(hits.length)} of ${whole(until)} match`}
        {filter && !loading && !isAny(question) ? <span> · {filter.spent.toFixed(1)} ms</span> : null}
      </span>
      <Btn action={actions.copy} data-testid="stream-copy">
        {said || (chosen ? `Copy ${whole(some)} ${some === 1 ? 'line' : 'lines'}` : loading ? 'Copy' : `Copy all ${whole(some)}`)}
      </Btn>
    </div>
  );
}
