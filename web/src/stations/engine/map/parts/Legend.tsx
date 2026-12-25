import type { ReactNode } from 'react';
import { FAST_BELOW, SLOW_ABOVE, widthOf } from '../topologyModel';
import { KindMark } from './KindMark';
import { arrowPath } from './LinkLayer';
import styles from '../EngineMapView.module.css';

function Sample({ band, calls, arrow }: { band: string; calls: number; arrow?: boolean }) {
  return (
    <svg width="24" height="12" className={styles.wire} data-band={band} aria-hidden="true">
      {calls ? <path className={styles.cable} d="M0 6H24" strokeWidth={widthOf(calls)} /> : null}
      <path className={styles.core} d="M0 6H24" />
      {arrow ? <path className={styles.arrow} d={arrowPath(calls, 1)} transform="translate(20 6)" /> : null}
    </svg>
  );
}

function Part({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      {children}
    </div>
  );
}

/** How to read the graph: what a width, a colour, an arrow and a shape mean. */
export function Legend() {
  return (
    <dl className={styles.legend}>
      <Part name="Calls/min">
        {[4, 16, 64].map((calls) => (
          <dd key={calls}>
            <Sample band="fast" calls={calls} />
            {calls}
          </dd>
        ))}
      </Part>
      <Part name="Delay">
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
      </Part>
      <Part name="Shape">
        {(['service', 'container', 'tool'] as const).map((kind) => (
          <dd key={kind}>
            <KindMark kind={kind} size={12} />
            {kind}
          </dd>
        ))}
      </Part>
      <Part name="Arrow">
        <dd>
          <Sample band="middle" calls={4} arrow />
          points at who is called
        </dd>
      </Part>
    </dl>
  );
}
