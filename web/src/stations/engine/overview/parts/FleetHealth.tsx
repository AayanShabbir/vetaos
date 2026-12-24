import { useMemo, useState } from 'react';
import { HarnessOrb } from '../../../../components/HarnessOrb';
import { Btn, hueProps, KeyValue, Panel, Row, RowList, SlideIn, StateChip } from '../../../../components/kit/kit';
import { resolveHarness, useEngineMap } from '../../../../data/engineMapStore';
import { harnessRecords } from '../../../../data/engineProvenance';
import { useEngine } from '../../../../data/engineStore';
import { HARNESS_SPECS } from '../../../../data/harnesses';
import { useStation } from '../../../../shell/useStation';
import { HARNESS_SAMPLE, tokensFor } from '../overviewSample';
import styles from '../TaskFirst.module.css';
import { Ring, Spark } from './Ring';

/** One card a harness: signed in, model, machine, usage. Choosing one slides in the rest. */
export function FleetHealth({ className }: { className?: string }) {
  const { liveHarnessNames } = useEngine();
  const { overrides, selectHarness, requestFleetControl } = useEngineMap();
  const { selectEngineTab } = useStation();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const harnesses = useMemo(
    () => harnessRecords(liveHarnessNames).map((h) => resolveHarness(h.id, overrides)),
    [overrides, liveHarnessNames],
  );
  const chosen = harnesses.find((h) => h.id === chosenId);
  const spec = (id: string) => HARNESS_SPECS.find((item) => item.id === id);
  const signedIn = harnesses.filter((h) => HARNESS_SAMPLE[h.id]?.signedIn).length;
  const sample = chosen ? HARNESS_SAMPLE[chosen.id] : undefined;

  return (
    <>
      <Panel
        className={className}
        aria-label="Fleet health"
        title="Fleet health"
        meta={`${signedIn} of ${harnesses.length} signed in`}
      >
        <RowList>
          {harnesses.map((h) => {
            const facts = HARNESS_SAMPLE[h.id];
            const mark = spec(h.id);
            const share = facts?.used == null ? null : facts.used / facts.limit;
            const hue = hueProps(h.id);
            return (
              <li key={h.id} className={hue.className} data-harness={hue['data-harness']}>
                <Row
                  className={`${styles.agent} ${styles.tight}`}
                  data-testid={`fleet-card-${h.id}`}
                  selected={chosenId === h.id}
                  onClick={() => setChosenId(h.id)}
                  title={
                    <span className={styles.agentName}>
                      {mark ? <HarnessOrb harness={mark} status={h.holoStatus} size={16} /> : null}
                      {h.name}
                    </span>
                  }
                  meta={`${mark?.model ?? '—'} · ${facts?.machine ?? '—'}`}
                  trailing={
                    <span className={styles.agentFacts}>
                      {facts?.signedIn ? null : <StateChip tone="fail">Signed out</StateChip>}
                      {facts?.signedIn ? (
                        <Spark values={tokensFor(h.id).slice(-7)} label={`${h.name} tokens, last 7 days`} />
                      ) : null}
                      <Ring
                        share={share}
                        label={share === null ? `${h.name} limit use not read` : `${h.name} ${Math.round(share * 100)}% of limit`}
                      />
                    </span>
                  }
                />
              </li>
            );
          })}
        </RowList>
      </Panel>

      <SlideIn
        open={Boolean(chosen)}
        onClose={() => setChosenId(null)}
        harness={chosen?.id}
        aria-label="Harness detail"
        title={chosen?.name}
        meta={chosen ? spec(chosen.id)?.model : undefined}
      >
        {chosen ? (
          <>
            <KeyValue
              rows={[
                ['Login', sample?.signedIn ? 'Signed in' : 'Signed out'],
                ['Machine', sample?.machine ?? '—'],
                ['State', chosen.holoLabel || '—'],
                ['Calls used', sample ? `${sample.used ?? '—'} of ${sample.limit}` : '—'],
                ['Tokens today', `${tokensFor(chosen.id).at(-1)}k`],
                ['Context', chosen.sampleContextPct || '—'],
                ['Current task', chosen.sampleTask || '—'],
                ['Last run', sample?.lastRun ?? '—'],
                ['Last error', sample?.lastError ?? 'None'],
                ['Heartbeat', chosen.sampleHeartbeat || '—'],
              ]}
            />
            <Btn
              variant="chosen"
              onClick={() => {
                selectHarness(chosen.id);
                requestFleetControl();
                selectEngineTab('fleet');
              }}
            >
              Open in Fleet
            </Btn>
          </>
        ) : null}
      </SlideIn>
    </>
  );
}
