import type { NodeKind } from '../topologyModel';
import styles from '../EngineMapView.module.css';

const SHAPE: Record<Exclude<NodeKind, 'agent'>, string> = {
  service: 'M8.5 8.5h7v7h-7z',
  container: 'M4.5 4.5h15v15h-15zM4.5 9.5h15',
  tool: 'M6 12h12M12 6v12',
};

/** What a node is, by its shape: a core, a box in a box, or a cross. An agent has its own state mark. */
export function KindMark({ kind, size }: { kind: Exclude<NodeKind, 'agent'>; size: number }) {
  return (
    <svg className={styles.kind} viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d="M.5 .5h23v23H.5z" />
      <path d={SHAPE[kind]} data-kind={kind} />
    </svg>
  );
}
