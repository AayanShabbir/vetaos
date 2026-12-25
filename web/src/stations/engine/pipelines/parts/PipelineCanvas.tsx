import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { pressAction, type NamedAction } from '../../../../actions/namedActions';
import { Panel, type Source } from '../../../../components/deck';
import { Btn, Meta, Segments } from '../../../../components/kit/kit';
import { useEngine } from '../../../../data/engineStore';
import { RECENT_RUNS, type PipelineNodeLayout } from '../../../../data/savant';
import type { Autopsy } from '../run/autopsy';
import { FAILED_RUN } from '../run/failedRunSample';
import { edgePoints, HEADER_HEIGHT, pathOf, project } from '../run/graphGeometry';
import { headlineAt } from '../run/headline';
import {
  clockText,
  criticalPath,
  finalPhase,
  handoverAt,
  isCriticalEdge,
  phaseAt,
  type Run,
} from '../run/runModel';
import { GraphEdge } from './GraphEdge';
import { GraphNode } from './GraphNode';
import { fmtClock, fmtDuration } from './runTimelineModel';
import { StateMark } from './StateMark';
import styles from './PipelineGraph.module.css';

export type RunChoice = 'current' | 'failed';

interface PipelineCanvasProps {
  source: Source;
  run: Run;
  at: number | null;
  choice: RunChoice;
  /** The workspace has a failed run in its record. */
  hasFailedRun: boolean;
  chooseRun: NamedAction;
  openAutopsy: NamedAction;
  autopsy: Autopsy | null;
  /** Pixels that the detail panel takes from the graph. */
  covered: number;
  popoverOpen: boolean;
  onTogglePopover: () => void;
  onSelectTaskWithExpand: (taskId: string) => void;
}

const PAN = 48;
const SMALLEST_TEXT_SCALE = 1;

export function PipelineCanvas({
  source,
  run,
  at,
  choice,
  hasFailedRun,
  chooseRun,
  openAutopsy,
  autopsy,
  covered,
  popoverOpen,
  onTogglePopover,
  onSelectTaskWithExpand,
}: PipelineCanvasProps) {
  const {
    mode,
    activeWorkspace,
    allWorkspaceTasks,
    filteredTasks,
    layout,
    selectedTaskId,
    unlinkedExpanded,
    refreshTick,
    setMode,
    toggleUnlinked,
    setNodePosition,
    refresh,
  } = useEngine();

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [resizeTick, setResizeTick] = useState(0);
  const fitKey = `${mode}|${activeWorkspace?.workspace_id ?? ''}|${layout.nodes.length}|${refreshTick}|${resizeTick}`;
  const [manual, setManual] = useState<{
    key: string;
    vp: { tx: number; ty: number; scale: number };
  } | null>(null);
  const [panning, setPanning] = useState(false);
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0 });
  const suppressNextNodeClickRef = useRef<string | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      setSize((old) => (old.width === width && old.height === height ? old : { width, height }));
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [resizeTick]);

  const room = useMemo(() => ({ width: size.width || 1000, height: size.height || 600 }), [size]);
  const view = useMemo(() => {
    // A panel at the side takes room from the view, not from the cards.
    const shape = project(layout, { width: room.width + covered - 16, height: room.height - 16 });
    const nodes = layout.nodes.map((node) => ({
      ...node,
      x: shape.left(node.x),
      y: shape.top(node.y),
      w: shape.cardW,
      h: shape.cardH,
    }));
    return { shape, nodes, byId: new Map(nodes.map((node) => [String(node.task.task_id), node])) };
  }, [layout, room, covered]);
  const { shape } = view;

  // The graph fills its room at full size. The chosen card moves out from under the detail panel.
  const fitted = useMemo(() => {
    const scale = Math.max(
      0.42,
      Math.min(1, (room.width + covered - 8) / shape.width, (room.height - 8) / shape.height),
    );
    let tx = (room.width + covered - shape.width * scale) / 2;
    const chosen = selectedTaskId && covered ? view.byId.get(selectedTaskId) : undefined;
    if (chosen) {
      const right = tx + (chosen.x + chosen.w) * scale;
      tx -= Math.max(0, right - (room.width - 24));
    }
    return { tx, ty: Math.max(4, (room.height - shape.height * scale) / 2), scale };
  }, [room, shape, view, selectedTaskId, covered]);
  const viewport = manual && manual.key === fitKey ? manual.vp : fitted;

  const fitView = useCallback(() => setManual(null), []);
  const zoomBy = useCallback(
    (factor: number) => {
      setManual((old) => {
        const now = old && old.key === fitKey ? old.vp : fitted;
        const scale = Math.max(0.28, Math.min(2.2, now.scale * factor));
        const ratio = scale / now.scale;
        const cx = room.width / 2;
        const cy = room.height / 2;
        return {
          key: fitKey,
          vp: { scale, tx: cx - (cx - now.tx) * ratio, ty: cy - (cy - now.ty) * ratio },
        };
      });
    },
    [room, fitKey, fitted],
  );
  const panBy = useCallback(
    (dx: number, dy: number) => {
      setManual((old) => {
        const now = old && old.key === fitKey ? old.vp : fitted;
        return { key: fitKey, vp: { ...now, tx: now.tx + dx, ty: now.ty + dy } };
      });
    },
    [fitKey, fitted],
  );

  useEffect(() => {
    const onResize = () => setResizeTick((tick) => tick + 1);
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => () => activeDragCleanupRef.current?.(), []);

  // React's wheel listener is passive, and this one has to stop the page zoom.
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (event: globalThis.WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 1.12 : 1 / 1.12);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  const headline = useMemo(() => headlineAt(run, at), [run, at]);
  const path = useMemo(() => criticalPath(run), [run]);
  const nameOf = (id: string) => run.rows.get(id)?.task.title || id;
  const chainIds = autopsy?.chain.map((event) => event.taskId) ?? [];
  const firstBad = autopsy?.causeKnown ? chainIds[0] : undefined;

  let overlay: { title: string; body: string; actions?: boolean } | null = null;
  let notice = '';
  if (mode !== 'demo') {
    overlay = {
      title: 'Offline / Snapshot state preview',
      body: 'The live read is off in this build, so what happens inside is not known. The sample run still works.',
      actions: true,
    };
    notice = 'Live read is off';
  } else if (!activeWorkspace) {
    overlay = {
      title: 'No matching workspace',
      body: 'Change the filters, or reset them, to see a pipeline.',
    };
  } else if (allWorkspaceTasks.length === 0) {
    const name = activeWorkspace.name || activeWorkspace.workspace_id;
    const last = RECENT_RUNS.find((item) => item.workspace === name);
    overlay = {
      title: 'Empty sandbox workspace',
      body: `No task is recorded in this workspace.${last ? ` Its last run began at ${last.time} and took ${last.duration}. ${last.outcome}${last.cause ? `: ${last.cause}` : ''}.` : ''}`,
    };
  } else if (filteredTasks.length === 0) {
    overlay = {
      title: 'No tasks match active filters',
      body: 'Switch off a Status or Priority filter to see more.',
    };
  } else if (activeWorkspace.edgeCount === 0) {
    notice = 'Unlinked tasks — grouped by stage';
  } else if (filteredTasks.length < allWorkspaceTasks.length) {
    notice = `Filtered ${filteredTasks.length} of ${allWorkspaceTasks.length} tasks`;
  }

  const titles = filteredTasks.map((task) => task.title || String(task.task_id));
  const sameTitle = new Set(titles).size < titles.length;
  const numbers = new Map(
    filteredTasks
      .map((task) => String(task.task_id))
      .sort()
      .map((id, index) => [id, index + 1]),
  );

  const onPanStart = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.button !== 1) return;
    if (
      (event.target as HTMLElement | null)?.closest(
        '.pipeline-node, button, a[href], [role="button"]',
      )
    )
      return;
    dragRef.current = { active: true, lastX: event.clientX, lastY: event.clientY };
    setPanning(true);
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // The pointer can be gone already. The drag then ends with the next event.
    }
  };
  const onPanMove = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag.active) return;
    panBy(event.clientX - drag.lastX, event.clientY - drag.lastY);
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
  };
  const onPanEnd = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setPanning(false);
  };

  const onCanvasKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, () => void> = {
      ArrowLeft: () => panBy(PAN, 0),
      ArrowRight: () => panBy(-PAN, 0),
      ArrowUp: () => panBy(0, PAN),
      ArrowDown: () => panBy(0, -PAN),
      '+': () => zoomBy(1.15),
      '=': () => zoomBy(1.15),
      '-': () => zoomBy(1 / 1.15),
      _: () => zoomBy(1 / 1.15),
      '0': fitView,
    };
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    keys[event.key]!();
  };

  const onNodeGrab = (event: PointerEvent<SVGGElement>, node: PipelineNodeLayout) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const el = event.currentTarget;
    const id = String(node.task.task_id);
    const from = { x: event.clientX, y: event.clientY };
    const scale = viewport.scale || 1;
    const moved = { ...node };
    let dragged = false;

    const onMove = (move: globalThis.PointerEvent) => {
      const dx = move.clientX - from.x;
      const dy = move.clientY - from.y;
      if (!dragged && Math.hypot(dx, dy) < 4) return;
      dragged = true;
      suppressNextNodeClickRef.current = id;
      el.dataset.dragging = 'true';
      moved.x = Math.round(node.x + dx / scale);
      moved.y = Math.round(node.y + dy / scale);
      el.setAttribute('transform', `translate(${moved.x}, ${moved.y})`);
      svgRef.current?.querySelectorAll('.pipeline-edge-group').forEach((group) => {
        const sourceId = group.getAttribute('data-edge-source');
        const targetId = group.getAttribute('data-edge-target');
        if (sourceId !== id && targetId !== id) return;
        const source = sourceId === id ? moved : view.byId.get(sourceId ?? '');
        const target = targetId === id ? moved : view.byId.get(targetId ?? '');
        if (!source || !target) return;
        const d = pathOf(edgePoints(source, target));
        group.querySelectorAll('path[data-line]').forEach((line) => line.setAttribute('d', d));
      });
    };
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      activeDragCleanupRef.current = null;
    };
    const onUp = () => {
      cleanup();
      delete el.dataset.dragging;
      if (!dragged) return;
      const place = shape.toLayout(moved.x, moved.y);
      setNodePosition(id, place.x, place.y);
      onSelectTaskWithExpand(id);
    };
    activeDragCleanupRef.current?.();
    activeDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };
  const onNodeOpen = (id: string) => {
    if (suppressNextNodeClickRef.current === id) {
      suppressNextNodeClickRef.current = null;
      return;
    }
    onSelectTaskWithExpand(id);
  };

  // The critical path lies on top, so that its line is never broken by another one.
  const weight = (sourceId: string, targetId: string) => {
    const { state } = handoverAt(run, sourceId, targetId, at);
    return (
      Number(isCriticalEdge(path, sourceId, targetId)) +
      (state === 'held' || state === 'broken' ? 2 : 0)
    );
  };
  const edges = [...layout.edges].sort(
    (a, b) => weight(a.sourceId, a.targetId) - weight(b.sourceId, b.targetId),
  );
  const columns = layout.colHeaders.map((column) => {
    const rows = view.nodes
      .filter(
        (node) =>
          node.depth === column.depthIdx ||
          (layout.layoutMode === 'constellation' && shape.left(column.x) === node.x),
      )
      .map((node) => String(node.task.task_id));
    const starts = rows.flatMap((id) => run.rows.get(id)?.start ?? []);
    const ends = rows.flatMap((id) => run.rows.get(id)?.end ?? []);
    const phases = rows.map((id) => phaseAt(run, id, at));
    const busy = (['failed', 'approval', 'running'] as const).find((phase) =>
      phases.includes(phase),
    );
    return {
      ...column,
      x: shape.left(column.x),
      times: starts.length
        ? `${fmtClock(Math.min(...starts))} to ${fmtClock(Math.max(...ends))}`
        : 'no times',
      busy,
    };
  });
  const packets = edges.flatMap((edge) => {
    const handover = handoverAt(run, edge.sourceId, edge.targetId, at);
    return handover.state === 'moving' ? [{ edge, waited: handover.waited }] : [];
  });

  const wsName =
    mode !== 'demo'
      ? 'Offline state preview'
      : activeWorkspace
        ? activeWorkspace.name || activeWorkspace.workspace_id
        : 'No matching workspace';
  const wsCounts =
    mode === 'demo' && activeWorkspace
      ? `${activeWorkspace.taskCount} tasks · ${activeWorkspace.edgeCount} edges`
      : mode === 'demo'
        ? '0 tasks · 0 edges'
        : 'counts not known';

  return (
    <Panel
      id="pipeline-graph-panel"
      className={styles.panel}
      title="What happens inside"
      source={source}
      hero
      aria-labelledby={undefined}
      aria-label="Pipeline graph"
      data-past={at !== null || undefined}
    >
      <div
        id="pipeline-top-capsule"
        className={styles.toolbar}
        role="toolbar"
        aria-label="Pipeline canvas controls"
      >
        <Btn
          id="btn-workspace-picker"
          className={styles.picker}
          aria-expanded={popoverOpen}
          aria-controls="pipeline-workspace-popover"
          onClick={onTogglePopover}
        >
          <span id="pipeline-active-ws-name">{wsName}</span>
          <Meta>
            <span id="pipeline-active-ws-counts">{wsCounts}</span>
          </Meta>
        </Btn>
        <Segments
          kind="tab"
          ariaLabel="Pipeline data source mode"
          value={mode === 'demo' ? 'demo' : 'live'}
          onSelect={(next) => next !== mode && setMode(next)}
          options={[
            {
              value: 'demo',
              label: 'Snapshot',
              id: 'btn-mode-demo',
              testId: 'pipeline-mode-demo',
              attrs: { 'data-pipeline-mode': 'demo' },
            },
            {
              value: 'live',
              label: 'Live',
              id: 'btn-mode-live',
              testId: 'pipeline-mode-live',
              attrs: { 'data-pipeline-mode': 'live' },
            },
          ]}
        />
        {hasFailedRun ? (
          <Segments<RunChoice>
            ariaLabel="Run that is shown"
            value={choice}
            onSelect={(next) => pressAction(chooseRun.name, next)}
            options={[
              { value: 'current', label: 'This run', testId: 'pipelines-run-current' },
              {
                value: 'failed',
                label: `Failed run ${FAILED_RUN.time}`,
                testId: 'pipelines-run-failed',
              },
            ]}
          />
        ) : null}
        <span className={styles.zoom} hidden={overlay !== null}>
          <Btn
            id="btn-pipeline-fit"
            data-graph-action="fit"
            aria-label="Center and auto-frame workflow graph"
            title="Center graph (0)"
            onClick={fitView}
          >
            Center
          </Btn>
          <Btn icon aria-label="Zoom out" onClick={() => zoomBy(1 / 1.15)}>
            −
          </Btn>
          <span
            id="pipeline-zoom-readout"
            aria-live="polite"
          >{`${Math.round(viewport.scale * 100)}%`}</span>
          <Btn icon aria-label="Zoom in" onClick={() => zoomBy(1.15)}>
            +
          </Btn>
        </span>
      </div>

      <div className={styles.headline} hidden={overlay !== null}>
        <div className={styles.answer} data-testid="pipelines-headline" data-phase={headline.phase}>
          <p className={styles.sentence}>
            <StateMark phase={headline.phase} />
            <span>{headline.text}</span>
          </p>
          <p className={styles.counts}>
            {headline.counts}
            {packets.slice(-1).map(({ edge, waited }) => (
              <span key={edge.sourceId} className={styles.carries}>
                {` · Handover ${waited ? `${fmtDuration(waited)} ` : ''}on the way to ${nameOf(edge.targetId)}`}
              </span>
            ))}
          </p>
        </div>
        {headline.failedId && !autopsy ? (
          <Btn
            variant="chosen"
            action={openAutopsy}
            arg={headline.failedId}
            data-testid="pipelines-headline-autopsy"
          >
            Open autopsy
          </Btn>
        ) : null}
        {run.hasTime ? (
          <p className={styles.clock} data-testid="pipelines-graph-moment">
            <strong>{at === null ? 'LATEST' : 'PAST'}</strong>
            <span>{clockText(at ?? run.end)}</span>
          </p>
        ) : null}
      </div>

      <div
        ref={canvasRef}
        id="pipeline-flow-canvas"
        className={`pipeline-stage-canvas ${styles.canvas}`}
        data-panning={panning || undefined}
        tabIndex={0}
        role="region"
        aria-label="Interactive pipeline graph. Arrow keys pan, plus and minus zoom, 0 centers."
        onPointerDown={onPanStart}
        onPointerMove={onPanMove}
        onPointerUp={onPanEnd}
        onPointerCancel={onPanEnd}
        onLostPointerCapture={onPanEnd}
        onKeyDown={onCanvasKeyDown}
      >
        <svg
          ref={svgRef}
          id="pipeline-svg"
          className={styles.svg}
          role="group"
          aria-label="Tasks and what they wait for"
        >
          {overlay ? null : (
            <g
              id="pipeline-svg-viewport"
              transform={`translate(${viewport.tx.toFixed(2)}, ${viewport.ty.toFixed(2)}) scale(${viewport.scale.toFixed(4)})`}
              style={
                { '--grow': Math.max(SMALLEST_TEXT_SCALE, 1 / viewport.scale) } as CSSProperties
              }
              data-far={viewport.scale < 0.8 || undefined}
              data-tight={viewport.scale < 0.96 || undefined}
            >
              {columns.map((column) => (
                <g
                  key={column.depthIdx}
                  transform={`translate(${column.x}, 0)`}
                  className={styles.column}
                  data-busy={column.busy}
                >
                  <text className={`pipeline-depth-title ${styles.columnName}`} x={0} y={12}>
                    {column.label}
                  </text>
                  <text className={styles.columnCount} x={shape.cardW} y={12} textAnchor="end">
                    {String(column.count)}
                  </text>
                  <text className={styles.columnTimes} x={0} y={29}>
                    {column.times}
                  </text>
                  <path
                    className={styles.columnLine}
                    d={`M0 ${HEADER_HEIGHT - 1.5}H${shape.cardW}`}
                  />
                </g>
              ))}
              <g>
                {edges.map((edge) => {
                  const from = view.byId.get(edge.sourceId);
                  const to = view.byId.get(edge.targetId);
                  if (!from || !to) return null;
                  const links = chainIds.some(
                    (id, index) => id === edge.sourceId && chainIds[index + 1] === edge.targetId,
                  );
                  return (
                    <GraphEdge
                      key={`${edge.sourceId}->${edge.targetId}`}
                      edge={edge}
                      points={edgePoints(from, to)}
                      handover={handoverAt(run, edge.sourceId, edge.targetId, at)}
                      critical={isCriticalEdge(path, edge.sourceId, edge.targetId)}
                      touched={edge.sourceId === selectedTaskId || edge.targetId === selectedTaskId}
                      cause={links}
                      names={[nameOf(edge.sourceId), nameOf(edge.targetId)]}
                    />
                  );
                })}
              </g>
              <g>
                {view.nodes.map((node) => {
                  const id = String(node.task.task_id);
                  return (
                    <GraphNode
                      key={`${choice}-${id}`}
                      node={node}
                      run={run}
                      at={at}
                      width={shape.cardW}
                      height={shape.cardH}
                      number={sameTitle ? (numbers.get(id) ?? null) : null}
                      selected={id === selectedTaskId}
                      critical={path.ids.includes(id)}
                      chain={
                        id === firstBad && id !== autopsy?.taskId
                          ? 'first'
                          : id === autopsy?.taskId
                            ? 'last'
                            : chainIds.includes(id)
                              ? 'link'
                              : null
                      }
                      onOpen={() => onNodeOpen(id)}
                      onGrab={(event) => onNodeGrab(event, node)}
                    />
                  );
                })}
              </g>
            </g>
          )}
        </svg>

        <div id="pipeline-canvas-overlay" className={styles.overlay} hidden={overlay === null}>
          <div className={styles.overlayCard}>
            <h2 id="pipeline-overlay-title">{overlay?.title}</h2>
            <p id="pipeline-overlay-body">{overlay?.body}</p>
            <div
              id="pipeline-overlay-actions"
              className={styles.overlayActions}
              hidden={!overlay?.actions}
            >
              <Btn id="btn-overlay-demo" variant="chosen" onClick={() => setMode('demo')}>
                Show the sample run
              </Btn>
              <Btn id="btn-overlay-retry" onClick={refresh}>
                Retry snapshot
              </Btn>
            </div>
          </div>
        </div>
      </div>

      <div className={styles.foot}>
        <p id="pipeline-stage-legend" className={styles.key} hidden={overlay !== null}>
          {path.ids.length > 1 ? (
            <span className={styles.keyPath}>
              <svg viewBox="0 0 24 8" aria-hidden="true">
                <path d="M0 2.5h24M0 5.5h24" />
              </svg>
              <span>
                <strong className={styles.keyName}>Critical path</strong>
                {` ${fmtDuration(path.work)} of work, ${fmtDuration(path.waited)} of waiting`}
                {path.longestWait ? (
                  <span className={styles.longest}>
                    {`. Longest wait ${fmtDuration(path.longestWait.seconds)}, before ${nameOf(path.longestWait.taskId)}`}
                  </span>
                ) : null}
              </span>
            </span>
          ) : null}
          <span className={styles.keyItem}>
            <svg viewBox="0 0 24 8" aria-hidden="true" data-packet>
              <path d="M0 4h18" />
              <path d="M16 0h8v8h-8z" />
            </svg>
            Handover
          </span>
        </p>
        <p
          id="pipeline-canvas-notice"
          className={styles.notice}
          hidden={!notice}
          role="status"
          aria-live="polite"
        >
          <span id="pipeline-canvas-notice-text">{notice}</span>
        </p>
      </div>

      <div
        id="pipeline-status-indicator"
        className="sr-only"
        data-source={mode === 'demo' ? 'demo' : 'offline'}
        role="status"
        aria-live="polite"
      >
        {mode === 'demo' ? 'Sample run' : 'Live read is off'}
      </div>

      <div
        id="pipeline-unlinked-ribbon"
        className={styles.unlinked}
        data-expanded={String(unlinkedExpanded)}
        hidden={overlay !== null || layout.unlinkedTasks.length === 0}
      >
        <button
          id="btn-toggle-unlinked"
          className={styles.unlinkedToggle}
          type="button"
          aria-expanded={unlinkedExpanded}
          aria-controls="pipeline-unlinked-list"
          onClick={toggleUnlinked}
        >
          <span id="pipeline-unlinked-summary">{`Unlinked tasks (${layout.unlinkedTasks.length})`}</span>
          <span aria-hidden="true">{unlinkedExpanded ? '−' : '+'}</span>
        </button>
        <div
          id="pipeline-unlinked-list"
          className={styles.unlinkedList}
          hidden={!unlinkedExpanded}
          role="list"
          aria-label="Unlinked workspace tasks"
        >
          {layout.unlinkedTasks.map((task) => {
            const id = String(task.task_id);
            return (
              <button
                key={id}
                type="button"
                className={styles.unlinkedChip}
                data-unlinked-task={id}
                aria-pressed={id === selectedTaskId}
                onClick={() => onSelectTaskWithExpand(id)}
              >
                <StateMark phase={at === null ? finalPhase(task) : phaseAt(run, id, at)} />
                <span>{task.title || id}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Panel>
  );
}
