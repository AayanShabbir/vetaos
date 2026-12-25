import { FAST_BELOW, SLOW_ABOVE, widthOf } from '../topologyModel';
import { KindMark } from './KindMark';
import styles from '../EngineMapView.module.css';

function Sample({ band, calls }: { band: string; calls: number }) {
  return (
    <svg width="24" height="12" className={styles.wire} data-band={band} aria-hidden="true">
      {calls ? <path className={styles.cable} d="M0 6H24" strokeWidth={widthOf(calls)} /> : null}
      <path className={styles.core} d="M0 6.5H24" />
    </svg>
  );
}

/** How to read the graph: what a width, a colour and a shape mean. */
export function Legend() {
  return (
    <dl className={styles.legend}>
      <div>
        <dt>Width: calls/min</dt>
        {[4, 16, 64].map((calls) => (
          <dd key={calls}>
            <Sample band="fast" calls={calls} />
            {calls}
          </dd>
        ))}
      </div>
      <div>
        <dt>Colour: delay</dt>
        <dd>
          <Sample band="fast" calls={16} />
          under {FAST_BELOW} ms
        </dd>
        <dd>
          <Sample band="middle" calls={16} />
          {FAST_BELOW} to {SLOW_ABOVE}
        </dd>
        <dd>
          <Sample band="slow" calls={16} />
          slow
        </dd>
        <dd>
          <Sample band="down" calls={0} />
          dropped
        </dd>
      </div>
      <div>
        <dt>Shape</dt>
        {(['service', 'container', 'tool'] as const).map((kind) => (
          <dd key={kind}>
            <KindMark kind={kind} size={12} />
            {kind}
          </dd>
        ))}
      </div>
    </dl>
  );
}
