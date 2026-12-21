import type {
  StationDataState,
  StationReadState,
} from '../../../components/StationReadout';
import '../../../tokens/v4r4-dark.css';
import styles from './G12PhoneApprovalExample.module.css';

export interface G12PhoneApprovalExampleProps {
  /** Read state override for tests. Shipped view default shows the labelled static example. */
  readState?: StationReadState;
  /** True when the real Engine ledger read is denied. Shows the example withheld, never a phone denial. */
  ledgerDenied?: boolean;
}

// Static design example only. No device, account, request, digest, timestamp or state is a live claim.
const EXAMPLE_NAMED_STATES = [
  { id: 'enrolled', word: 'Enrolled', glyph: '●' },
  { id: 'needs-approval', word: 'Needs approval', glyph: '◇' },
  { id: 'revoked', word: 'Revoked', glyph: '✕' },
  { id: 'locked', word: 'Locked', glyph: '○' },
  { id: 'expired', word: 'Expired', glyph: '◐' },
  { id: 'lost-link', word: 'Lost link', glyph: '▬' },
  { id: 'unknown', word: 'Unknown', glyph: '◆' },
] as const;

const EXAMPLE_DIFF = [
  { field: 'Example field · Harness', earlier: 'Example harness v7', now: 'Example harness v8' },
  { field: 'Example field · Host', earlier: 'Example host A', now: 'Example host B' },
] as const;

const NO_TRANSPORT_REASON = 'Disabled · no phone approval transport connected.';
const OWNER_APPROVAL_REASON =
  'Requires owner approval · disabled in this read-only example.';
const NO_READBACK_REASON = 'Disabled · no phone approval ledger read path in this build.';

interface DisabledActionProps {
  id: string;
  label: string;
  reason: string;
  primary?: boolean;
}

function DisabledAction({ id, label, reason, primary = false }: DisabledActionProps) {
  return (
    <div className={styles.action}>
      <button
        type="button"
        className={primary ? styles.primaryBtn : styles.plainBtn}
        data-testid={id}
        aria-disabled="true"
        aria-describedby={`${id}-reason`}
      >
        {label}
      </button>
      <p className={styles.reason} id={`${id}-reason`} data-testid={`${id}-reason`}>
        {reason}
      </p>
    </div>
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
  const raw = resolveExampleReadState(readState);
  const resolved: StationReadState = ledgerDenied ? 'unavailable' : raw;
  const dataState: StationDataState | null = resolved === 'local' ? null : resolved;
  const copy = ledgerDenied ? LEDGER_DENIED_COPY : dataState ? STATE_COPY[dataState] : null;

  return (
    <section
      className={styles.root}
      data-testid="g12-phone-approval"
      data-read-state={resolved}
      aria-labelledby="g12-title"
    >
      <header className={styles.header}>
        <div className={styles.headingBlock}>
          <p className={styles.eyebrow}>Engine · Read-only example</p>
          <h2 id="g12-title" className={styles.title}>
            Phone approvals
          </h2>
          <p className={styles.route}>
            {dataState === null
              ? 'Route Engine › Phone approvals · Source Example data'
              : 'Route Engine › Phone approvals · Source Simulated example'}
          </p>
        </div>
        <div className={styles.chips}>
          <span className={styles.chip} data-testid="g12-provenance">
            {dataState === null
              ? 'Example data · Not live / Not probed'
              : ledgerDenied
                ? 'Simulated example · unavailable · Engine ledger denied'
                : `Simulated example · ${dataState}`}
          </span>
          <span className={styles.chip}>Design target, not implemented</span>
          <span className={styles.chip}>Read-only</span>
        </div>
      </header>

      {dataState !== null && copy !== null ? (
        <div
          className={styles.stateCard}
          data-testid="g12-state"
          data-state={dataState}
          role={dataState === 'denied' ? 'alert' : 'status'}
        >
          <h3 className={styles.panelTitle}>{copy.heading}</h3>
          <p className={styles.bodyCopy}>{copy.body}</p>
          <p className={styles.note}>{copy.note}</p>
          {copy.readback ? (
            <DisabledAction
              id="g12-check-ledger"
              label="Check run ledger"
              reason={NO_READBACK_REASON}
            />
          ) : null}
        </div>
      ) : (
        <div className={styles.body}>
          <p className={styles.boundary} data-testid="g12-boundary">
            Example data only. No phone is enrolled, no request exists, no ledger is read, and no
            approval is sent.
          </p>
          <p className={styles.note}>
            Device frame is a plain outline. No remote control or replay exists.
          </p>

          <div className={styles.layout}>
            <div className={styles.column}>
              <section className={styles.panel} aria-label="Enrolled device · Example data">
                <header className={styles.panelHead}>
                  <h3 className={styles.panelTitle}>Enrolled device · Example data</h3>
                  <span className={styles.stateWord}>
                    <span aria-hidden="true">●</span> Example state · Enrolled
                  </span>
                </header>
                <dl className={styles.kv}>
                  <div>
                    <dt>Phone</dt>
                    <dd>Example phone</dd>
                  </div>
                  <div>
                    <dt>Account</dt>
                    <dd>Example account · masked</dd>
                  </div>
                  <div>
                    <dt>Host</dt>
                    <dd>Example host</dd>
                  </div>
                </dl>
                <DisabledAction
                  id="g12-revoke"
                  label="Revoke device"
                  reason={OWNER_APPROVAL_REASON}
                />
                <DisabledAction
                  id="g12-lock"
                  label="Lock device"
                  reason={OWNER_APPROVAL_REASON}
                />
                <DisabledAction
                  id="g12-proof"
                  label="Send proof notification"
                  reason={OWNER_APPROVAL_REASON}
                />
              </section>

              <section className={styles.panel} aria-label="Pending request · Example data">
                <header className={styles.panelHead}>
                  <h3 className={styles.panelTitle}>Pending request · Example data</h3>
                  <span className={styles.stateWord}>
                    <span aria-hidden="true">◇</span> Example state · Needs approval
                  </span>
                </header>
                <div className={styles.phoneFrame} data-testid="g12-phone-frame">
                  <p className={styles.frameLabel}>
                    Device frame is a plain outline · Design target, not implemented
                  </p>
                  <p className={styles.frameTitle}>Example phone sheet · Grade sync sample</p>
                  <p className={styles.note}>
                    Target changed. Your earlier consent no longer applies. Review the diff and
                    approve again.
                  </p>
                  <table className={styles.diff}>
                    <thead>
                      <tr>
                        <th scope="col">Field</th>
                        <th scope="col">Earlier</th>
                        <th scope="col">Now</th>
                      </tr>
                    </thead>
                    <tbody>
                      {EXAMPLE_DIFF.map((row) => (
                        <tr key={row.field}>
                          <td>{row.field}</td>
                          <td>{row.earlier}</td>
                          <td>{row.now}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className={styles.binding}>
                    Content version v8 · bound to this hash
                    <span className={styles.digest}>Example digest · not a real hash</span>
                  </p>
                  <p className={styles.note}>Expires 14:30 UTC · Example data</p>
                  <p className={styles.warning} data-testid="g12-warning">
                    <span aria-hidden="true">▲</span> Warning · Irreversible effect. Approved runs
                    cannot be replayed. A stop may leave partial results.
                  </p>
                  <DisabledAction
                    id="g12-approve"
                    label="Approve run on Example host"
                    reason={NO_TRANSPORT_REASON}
                    primary
                  />
                  <DisabledAction
                    id="g12-decline"
                    label="Decline · keep request"
                    reason={NO_TRANSPORT_REASON}
                  />
                  <p className={styles.note}>
                    Read only · nothing submits, declines, revokes, locks or sends.
                  </p>
                </div>
              </section>
            </div>

            <div className={styles.column}>
              <section className={styles.panel} aria-label="Named states · Example data">
                <header className={styles.panelHead}>
                  <h3 className={styles.panelTitle}>Named states · Example data</h3>
                </header>
                <p className={styles.note}>
                  Static state words with shapes. Not read results.
                </p>
                <ul className={styles.states} data-testid="g12-states">
                  {EXAMPLE_NAMED_STATES.map((state) => (
                    <li
                      key={state.id}
                      className={styles.stateCard}
                      data-testid={`g12-state-${state.id}`}
                    >
                      <span className={styles.stateWord}>
                        <span aria-hidden="true">{state.glyph}</span> {state.word}
                      </span>
                      <span className={styles.stateTag}>Example only</span>
                    </li>
                  ))}
                </ul>
                <DisabledAction
                  id="g12-check-ledger"
                  label="Check run ledger"
                  reason={NO_READBACK_REASON}
                />
                <p className={styles.note}>
                  The result is unknown. The run may have started. Check the run ledger before
                  approving again. No replay.
                </p>
              </section>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
