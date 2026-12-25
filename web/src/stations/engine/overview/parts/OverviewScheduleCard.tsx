import { Panel } from '../../../../components/deck';
import { DataTable, Meta, StateChip, type Tone } from '../../../../components/kit/kit';
import { OVERVIEW_SAMPLE_SCHEDULE } from '../../../../data/engine';
import { canonicalHarnessName } from '../../../../data/harnesses';
import { SAMPLE } from '../overviewStory';
import styles from '../EngineOverviewView.module.css';

const TONES: Record<string, Tone> = {
  'is-green': 'ok',
  'is-blue': 'ok',
  'is-amber': 'wait',
  'is-red': 'wait', // blocked: it waits on other steps
  'is-neutral': 'idle',
};

function formatScheduleTitle(raw: string): string {
  const parts = raw.split(' · ');
  if (parts.length > 1) {
    parts[parts.length - 1] = canonicalHarnessName(parts[parts.length - 1]!);
  }
  return parts.join(' · ');
}

export function OverviewScheduleCard() {
  return (
    <Panel
      id="overview-schedule"
      title="Upcoming schedule"
      source={SAMPLE}
    >
      <Meta>Phase roadmap</Meta>
      <div className={styles.clipSecond}>
        <DataTable
          label="Upcoming schedule"
          rows={OVERVIEW_SAMPLE_SCHEDULE}
          rowKey={(s) => s.title}
          columns={[
            {
              key: 'state',
              label: 'State',
              // The pill text is "glyph Word"; the kit chip draws its own glyph.
              render: (s) => (
                <StateChip tone={TONES[s.pillClass]}>{s.pillText.split(' ')[1]}</StateChip>
              ),
            },
            {
              key: 'step',
              label: 'Step',
              render: (s) => (
                <span title={formatScheduleTitle(s.title)}>{formatScheduleTitle(s.title)}</span>
              ),
            },
            { key: 'phase', label: 'Phase', render: (s) => s.phase },
          ]}
        />
      </div>
    </Panel>
  );
}
