import { useState } from 'react';
import {
  Btn,
  DataTable,
  Empty,
  KeyValue,
  Meta,
  Panel,
  StateChip,
  type Tone,
} from '../../../components/kit/kit';
import type {
  StationDataState,
  StationReadState,
} from '../../../components/StationReadout';
import styles from './G12PhoneApprovalExample.module.css';

export interface G12PhoneApprovalExampleProps {
  /** Read state override for tests. Shipped view default shows the labelled static example. */
  readState?: StationReadState;
  /** True when the real Engine ledger read is denied. Shows the example withheld, never a phone denial. */
  ledgerDenied?: boolean;
}

// Static design example only. No device, account, request, digest, timestamp or state is a live claim.
const EXAMPLE_NAMED_STATES: ReadonlyArray<{ id: string; word: string; tone: Tone }> = [
  { id: 'enrolled', word: 'Enrolled', tone: 'ok' },
  { id: 'needs-approval', word: 'Needs approval', tone: 'wait' },
  { id: 'revoked', word: 'Revoked', tone: 'fail' },
  { id: 'locked', word: 'Locked', tone: 'idle' },
  { id: 'expired', word: 'Expired', tone: 'idle' },
  { id: 'lost-link', word: 'Lost link', tone: 'fail' },
  { id: 'unknown', word: 'Unknown', tone: 'idle' },
];

const EXAMPLE_DIFF = [
  { field: 'Harness', earlier: 'Example harness v7', now: 'Example harness v8' },
  { field: 'Host', earlier: 'Example host A', now: 'Example host B' },
] as const;

const NO_TRANSPORT_REASON = 'Disabled · no phone approval transport connected.';
const OWNER_APPROVAL_REASON =
  'Requires owner approval · disabled in this read-only example.';
const NO_READBACK_REASON = 'Disabled · no phone approval ledger read path in this build.';

/** Stays focusable and points at the line that says why it cannot run. */
function DisabledAction({
  id,
  label,
  reasonId,
  primary = false,
}: {
  id: string;
  label: string;
  reasonId: string;
  primary?: boolean;
}) {
  return (
    <Btn
      variant={primary ? 'chosen' : 'outline'}
      data-testid={id}
      aria-disabled="true"
      aria-describedby={reasonId}
    >
      {label}
    </Btn>
  );
}

function Reason({ id, children }: { id: string; children: string }) {
  return (
    <Meta>
      <span id={id} data-testid={id}>
        {children}
      </span>
    </Meta>
  );
}

interface StateCopy {
  heading: string;
  body: string;
  note: string;
  readback: boolean;
}

const STATE_COPY: Record<StationDataState, StateCopy> = {
  unavailable: {
    heading: 'Unavailable · No phone approval read path',
    body: 'No phone approval ledger read exists in this build. No device, request or status is shown.',
    note: 'Simulated example unavailable state · not a live source or permission result',
    readback: true,
  },
  denied: {
    heading: 'Denied · Example withheld',
    body: 'Example access denied · example fixtures are withheld. No cache is read.',
    note: 'Simulated example denied state · not a live source or permission result',
    readback: false,
  },
  empty: {
    heading: 'Empty · Nothing waits',
    body: 'Simulated example empty state: zero pending requests. Zero is a result, not a failure.',
    note: 'Simulated example empty state · not a live source or permission result',
    readback: true,
  },
};

const LEDGER_DENIED_COPY: StateCopy = {
  heading: 'Unavailable · Example withheld by ledger state',
  body: 'Engine ledger access is denied. Phone approval example fixtures are withheld. No phone approval read was attempted.',
  note: 'Example withheld by Engine ledger denied state · not a phone permission result',
  readback: false,
};

function isDataState(value: unknown): value is StationDataState {
  return value === 'unavailable' || value === 'denied' || value === 'empty';
}

// Local validation keeps empty or invalid overrides fail-closed without changing the shared resolver.
function resolveExampleReadState(readState?: StationReadState): StationReadState {
  if (readState !== undefined) {
    return readState === 'local' || isDataState(readState) ? readState : 'unavailable';
  }
  if (typeof window !== 'undefined') {
    const params = new URLSearchParams(window.location.search);
    if (params.has('readState')) {
      const raw = params.get('readState');
      return raw === 'local' || isDataState(raw) ? raw : 'unavailable';
    }
  }
  return 'local';
}

export function G12PhoneApprovalExample({
  readState,
  ledgerDenied = false,
}: G12PhoneApprovalExampleProps) {
  const [shown, setShown] = useState(false);
  const raw = resolveExampleReadState(readState);
  const resolved: StationReadState = ledgerDenied ? 'unavailable' : raw;
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;
  const copy = ledgerDenied ? LEDGER_DENIED_COPY : dataState ? STATE_COPY[dataState] : null;

  const checkLedger = (
    <div className={styles.actions}>
      <DisabledAction id="g12-check-ledger" label="Check run ledger" reasonId="g12-check-ledger-reason" />
      <Reason id="g12-check-ledger-reason">{NO_READBACK_REASON}</Reason>
    </div>
  );

  return (
    <section
      className={styles.root}
      data-testid="g12-phone-approval"
      data-read-state={resolved}
      aria-labelledby="g12-title"
    >
      <header className={styles.header}>
        <h2 id="g12-title" className={styles.title}>
          Phone approvals
        </h2>
        <Meta>
          <span data-testid="g12-provenance">
            {dataState === null
              ? 'Not live · Not probed'
              : ledgerDenied
                ? 'Simulated example · unavailable · Engine ledger denied'
                : `Simulated example · ${dataState}`}
          </span>
        </Meta>
        <Meta>Design target, not implemented</Meta>
        <Meta>Read-only</Meta>
        {dataState === null ? (
          <Btn
            className={styles.showBtn}
            data-testid="g12-show"
            aria-expanded={shown}
            aria-controls="g12-phone-body"
            onClick={() => setShown((value) => !value)}
          >
            {shown ? 'Hide' : 'Show'}
          </Btn>
        ) : null}
      </header>

      {dataState !== null && copy !== null ? (
        <div data-testid="g12-state" data-state={dataState} role={dataState === 'denied' ? 'alert' : 'status'}>
          <Empty title={copy.heading}>
            <p>{copy.body}</p>
            <Meta>{copy.note}</Meta>
            {copy.readback ? checkLedger : null}
          </Empty>
        </div>
      ) : shown ? (
        <div id="g12-phone-body" className={styles.body}>
          <Meta>
            <span data-testid="g12-boundary">
              No phone is enrolled, no request exists, no ledger is read, and no approval is sent.
              Device frame is a plain outline. No remote control or replay exists.
            </span>
          </Meta>
          <div className={styles.grid}>
            <Panel title="Grade sync sample" meta="Example phone sheet" actions={<StateChip tone="wait">Needs approval</StateChip>}>
              <div className={styles.sheet} data-testid="g12-phone-frame">
                <p>Target changed. Your earlier consent no longer applies. Review the diff and approve again.</p>
                <DataTable
                  label="Changes since your last approval"
                  columns={[
                    { key: 'field', label: 'Field', render: (row) => row.field },
                    { key: 'earlier', label: 'Earlier', render: (row) => row.earlier },
                    { key: 'now', label: 'Now', render: (row) => row.now },
                  ]}
                  rows={EXAMPLE_DIFF}
                  rowKey={(row) => row.field}
                />
                <Meta>
                  Content version v8 · bound to this hash · Example digest · not a real hash · Expires
                  14:30 UTC
                </Meta>
                <p className={styles.warning} data-testid="g12-warning">
                  <span aria-hidden="true">▲</span> Warning · Irreversible effect. Approved runs cannot
                  be replayed. A stop may leave partial results.
                </p>
                <div className={styles.actions}>
                  <DisabledAction
                    id="g12-approve"
                    label="Approve run on Example host"
                    reasonId="g12-transport-reason"
                    primary
                  />
                  <DisabledAction id="g12-decline" label="Decline · keep request" reasonId="g12-transport-reason" />
                </div>
                <Reason id="g12-transport-reason">{NO_TRANSPORT_REASON}</Reason>
                <Meta>Read only · nothing submits, declines, revokes, locks or sends.</Meta>
              </div>
            </Panel>

            <Panel title="Enrolled device" bodyClassName={styles.tight} actions={<StateChip tone="ok">Enrolled</StateChip>}>
              <KeyValue
                rows={[
                  ['Phone', 'Example phone'],
                  ['Account', 'Example account · masked'],
                  ['Host', 'Example host'],
                ]}
              />
              <div className={styles.actions}>
                <DisabledAction id="g12-revoke" label="Revoke device" reasonId="g12-owner-reason" />
                <DisabledAction id="g12-lock" label="Lock device" reasonId="g12-owner-reason" />
                <DisabledAction id="g12-proof" label="Send proof notification" reasonId="g12-owner-reason" />
              </div>
              <Reason id="g12-owner-reason">{OWNER_APPROVAL_REASON}</Reason>
              <Meta>Static state words with shapes. Not read results.</Meta>
              <ul className={styles.states} data-testid="g12-states">
                {EXAMPLE_NAMED_STATES.map((state) => (
                  <li key={state.id} data-testid={`g12-state-${state.id}`}>
                    <StateChip tone={state.tone} boxed>
                      {state.word}
                    </StateChip>
                  </li>
                ))}
              </ul>
              {checkLedger}
              <Meta>
                The result is unknown. The run may have started. Check the run ledger before approving
                again. No replay.
              </Meta>
            </Panel>
          </div>
        </div>
      ) : null}
    </section>
  );
}
