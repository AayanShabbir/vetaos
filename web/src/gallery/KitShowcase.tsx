import { useState } from 'react';
import {
  Btn,
  Count,
  DataTable,
  Empty,
  KeyValue,
  Meter,
  PageHeading,
  Panel,
  Row,
  RowList,
  SearchField,
  Segments,
  StateChip,
  TaskCard,
} from '../components/kit/kit';

/** Every Engine part in every state, on one page. */
export function KitShowcase() {
  const [view, setView] = useState<'open' | 'all'>('open');
  return (
    <div data-space="engine" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <PageHeading
        title="Tab name"
        facts="One line of facts"
        sources={[{ id: 'example', name: 'Example source', tone: 'fail', state: 'Unavailable', detail: 'Why it failed', reread: () => {} }]}
      />
      <Panel title="Parts" meta="Panel with heading">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <Btn>Outline</Btn>
          <Btn variant="chosen">Chosen</Btn>
          <Btn variant="quiet">Quiet</Btn>
          <Btn variant="danger">Danger</Btn>
          <Btn disabled>Disabled</Btn>
          <Btn icon aria-label="Add">
            +
          </Btn>
          <Count>3</Count>
          <StateChip tone="ok">Done</StateChip>
          <StateChip tone="wait">Waiting</StateChip>
          <StateChip tone="fail">Failed</StateChip>
          <StateChip boxed>Idle</StateChip>
        </div>
        <Segments
          label="Show"
          ariaLabel="Example filter"
          value={view}
          onSelect={setView}
          options={[
            { value: 'open', label: 'Open' },
            { value: 'all', label: 'All' },
          ]}
        />
        <SearchField label="Example search" placeholder="Filter…" />
        <RowList>
          <li>
            <Row title="Chosen row" meta="7 tasks · updated 2d ago" selected trailing={<StateChip tone="ok">Open</StateChip>} />
          </li>
          <li>
            <Row title="Row" meta="3 tasks" />
          </li>
        </RowList>
        <DataTable
          label="Example table"
          rows={[{ id: 'a', name: 'First' }]}
          rowKey={(row) => row.id}
          selectedKey="a"
          onSelect={() => {}}
          columns={[{ key: 'name', label: 'Name', render: (row) => row.name }]}
        />
        <TaskCard who="Claude" title="Task card" state="Waiting" tone="wait" trailing="06m 10s" selected />
        <KeyValue rows={[['Key', 'Value']]} />
        <Meter label="Example meter" value={40} />
        <Empty title="Nothing here">
          <p>One line that says why.</p>
        </Empty>
        <Empty title="Could not read" error />
        <Empty title="Loading" loading />
      </Panel>
    </div>
  );
}
