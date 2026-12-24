import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { Btn, hueProps, Meta, Panel, Segments } from '../../../../components/kit/kit';
import { useEngine } from '../../../../data/engineStore';
import { HARNESS_SPECS, canonicalHarnessName } from '../../../../data/harnesses';
import { HarnessSprite } from '../../../../components/HarnessSprite';
import { HARNESS_SAMPLE } from '../../overview/overviewSample';
import { toSpriteState } from '../../../../components/HarnessOrb';
import {
  COL_GAP,
  CONSTELLATION_COL_GAP,
  HEADER_H,
  HEADER_Y,
  NODE_W,
  WORLD_PAD,
  computeEdgePath,
  formatStatusLabel,
  gateBadgeInfo,
  mapTaskStage,
  type PipelineNodeLayout,
} from '../../../../data/savant';
import styles from '../EnginePipelinesView.module.css';

interface PipelineCanvasProps {
  popoverOpen: boolean;
  onTogglePopover: () => void;
  onSelectTaskWithExpand: (taskId: string) => void;
}

const HARNESS_ACCENT_MAP: Record<string, string | undefined> = {
  antigravity: styles.isHarnessAntigravity,
  claude: styles.isHarnessClaude,
  codex: styles.isHarnessCodex,
  hermes: styles.isHarnessHermes,
  gemini: styles.isHarnessGemini,
  opencode: styles.isHarnessOpencode,
};

const GATE_CLASS_MAP = {
  'is-green': styles.isGreen,
  'is-amber': styles.isAmber,
  'is-red': styles.isRed,
  'is-neutral': styles.isNeutral,
} as const;

function applyTextFloor(group: SVGGElement | null, scale: number) {
  if (!group || !(scale > 0)) return;
  group.querySelectorAll('text').forEach((node) => {
    if (!node.dataset.baseFontPx) {
      node.style.fontSize = '';
      node.dataset.baseFontPx = String(parseFloat(getComputedStyle(node).fontSize) || 11);
    }
    const base = Number(node.dataset.baseFontPx);
    node.style.fontSize = base * scale < 11 ? `${(11 / scale).toFixed(2)}px` : '';
  });
}

export function PipelineCanvas({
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
  const viewportRef = useRef<SVGGElement | null>(null);
  const [resizeTick, setResizeTick] = useState(0);
  const fitKey = `${mode}|${activeWorkspace?.workspace_id ?? ''}|${layout.nodes.length}|${refreshTick}|${resizeTick}`;
  const [manualViewport, setManualViewport] = useState<{
    key: string;
    vp: { tx: number; ty: number; scale: number };
  } | null>(null);
  const [isCanvasDragging, setIsCanvasDragging] = useState(false);

  const dragRef = useRef<{
    active: boolean;
    lastX: number;
    lastY: number;
  }>({ active: false, lastX: 0, lastY: 0 });
  const suppressNextNodeClickRef = useRef<string | null>(null);
  const activeDragCleanupRef = useRef<(() => void) | null>(null);

  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => {
      const { width, height } = el.getBoundingClientRect();
      setSize((prev) =>
        prev.width === width && prev.height === height ? prev : { width, height },
      );
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [resizeTick]);

  const getSafeCanvasRect = useCallback(
    () => ({ width: size.width || 1000, height: size.height || 600 }),
    [size],
  );

  // Fit the graph, then spread its columns and rows into what is left. 1.5 keeps text under 20px.
  const fit = useMemo(() => {
    const safe = getSafeCanvasRect();
    const { width, height } = layout.bounds;
    const availW = safe.width - 32;
    const availH = safe.height - 32;
    const scale = Math.max(0.42, Math.min(1.5, availW / Math.max(1, width), availH / Math.max(1, height)));
    const measured = size.width > 0;
    const kx = measured ? Math.min(2.2, Math.max(1, availW / (width * scale))) : 1;
    const ky = measured ? Math.min(1.6, Math.max(1, availH / (height * scale))) : 1;
    return {
      scale,
      kx,
      ky,
      tx: (safe.width - width * kx * scale) / 2,
      ty: Math.max(8, (safe.height - height * ky * scale) / 2),
    };
  }, [getSafeCanvasRect, layout.bounds, size.width]);

  const { kx, ky } = fit;
  const autoFitViewport = useMemo(
    () => ({ tx: fit.tx, ty: fit.ty, scale: fit.scale }),
    [fit],
  );

  const view = useMemo(() => {
    const nodes = layout.nodes.map((n) => ({ ...n, x: n.x * kx, y: n.y * ky }));
    const byId = new Map(nodes.map((n) => [String(n.task.task_id), n]));
    return {
      nodes,
      colHeaders: layout.colHeaders.map((c) => ({ ...c, x: c.x * kx })),
      edges: layout.edges.map((edge) => {
        const from = byId.get(edge.sourceId);
        const to = byId.get(edge.targetId);
        return from && to ? { ...edge, d: computeEdgePath(from, to) } : edge;
      }),
      height: layout.bounds.height * ky,
    };
  }, [layout, kx, ky]);

  const viewport =
    manualViewport && manualViewport.key === fitKey ? manualViewport.vp : autoFitViewport;

  const fitView = useCallback(() => {
    setManualViewport(null);
  }, []);

  const zoomBy = useCallback(
    (factor: number) => {
      const safe = getSafeCanvasRect();
      const cx = safe.width / 2;
      const cy = safe.height / 2;
      setManualViewport((prev) => {
        const cur = prev && prev.key === fitKey ? prev.vp : autoFitViewport;
        const nextScale = Math.max(0.28, Math.min(2.2, cur.scale * factor));
        const ratio = nextScale / cur.scale;
        return {
          key: fitKey,
          vp: {
            scale: nextScale,
            tx: cx - (cx - cur.tx) * ratio,
            ty: cy - (cy - cur.ty) * ratio,
          },
        };
      });
    },
    [getSafeCanvasRect, fitKey, autoFitViewport],
  );

  const panBy = useCallback(
    (dx: number, dy: number) => {
      setManualViewport((prev) => {
        const cur = prev && prev.key === fitKey ? prev.vp : autoFitViewport;
        return {
          key: fitKey,
          vp: {
            ...cur,
            tx: cur.tx + dx,
            ty: cur.ty + dy,
          },
        };
      });
    },
    [fitKey, autoFitViewport],
  );

  // Resize listener to refit graph
  useEffect(() => {
    const onResize = () => {
      setResizeTick((t) => t + 1);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    return () => {
      activeDragCleanupRef.current?.();
    };
  }, []);

  // Non-passive wheel zoom listener
  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: globalThis.WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomBy]);

  // Measure & wrap SVG node titles in real Chromium, and enforce 11px text floor
  useLayoutEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const SVG_NS = 'http://www.w3.org/2000/svg';

    let cancelled = false;
    const measureAndWrap = () => {
      if (cancelled || !viewportRef.current) return;
      const curVp = viewportRef.current;
      // Enlarge small text first, so titles wrap at the size they are drawn.
      applyTextFloor(curVp, viewport.scale);
      curVp.querySelectorAll<SVGTextElement>('.pipeline-node-title').forEach((first) => {
        const parent = first.parentNode;
        if (!parent) return;
        parent.querySelectorAll('.pipeline-node-title-line2').forEach((extra) => extra.remove());

        const full = first.getAttribute('data-full-title') || '';
        first.textContent = full;
        if (typeof first.getComputedTextLength !== 'function') return;

        const words = full.split(/\s+/);
        const lines = ['', ''];
        let row = 0;
        for (const word of words) {
          const candidate = lines[row] ? `${lines[row]} ${word}` : word;
          first.textContent = candidate;
          if (first.getComputedTextLength() <= NODE_W - 20) {
            lines[row] = candidate;
            continue;
          }
          if (row === 0 && lines[0]) {
            row = 1;
            lines[1] = word;
          } else {
            lines[row] = candidate;
            break;
          }
        }
        const consumed = lines.join(' ').trim();
        const currentLine = lines[row] ?? '';
        first.textContent = currentLine;
        if (consumed !== full || first.getComputedTextLength() > NODE_W - 20) {
          let last = currentLine;
          do {
            first.textContent = `${last}…`;
            if (first.getComputedTextLength() <= NODE_W - 20) break;
            last = last.slice(0, -1);
          } while (last);
          lines[row] = `${last}…`;
        }
        first.textContent = lines[0] ?? '';
        if (lines[1]) {
          const second = document.createElementNS(SVG_NS, 'text');
          second.setAttribute('x', '10');
          second.setAttribute('y', '60');
          second.setAttribute('class', `pipeline-node-title pipeline-node-title-line2 ${styles.pipelineNodeTitle}`);
          second.textContent = lines[1];
          parent.appendChild(second);
        }
      });

      applyTextFloor(curVp, viewport.scale);
    };

    measureAndWrap();
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(measureAndWrap);
    }
    return () => {
      cancelled = true;
    };
  }, [view.nodes, viewport.scale]);

  // Overlay state calculation
  let overlayVisible = false;
  let overlayTitle = '';
  let overlayBody = '';
  let overlayActionsVisible = false;
  let noticeText = '';
  let noticeIsError = false;

  if (mode !== 'demo') {
    overlayVisible = true;
    overlayTitle = 'Offline / Snapshot state preview';
    overlayBody =
      'Pure-design build with zero live backend wiring. Switch back to the sample flow to inspect interactive DAG pipelines.';
    overlayActionsVisible = true;
    noticeText = 'Offline State Preview · Pure Design Surface (zero backend calls)';
    noticeIsError = true;
  } else if (!activeWorkspace) {
    overlayVisible = true;
    overlayTitle = 'No matching workspace';
    overlayBody = 'Adjust workspace filters or reset to inspect the sample pipelines.';
  } else if (allWorkspaceTasks.length === 0) {
    overlayVisible = true;
    overlayTitle = 'Empty sandbox workspace';
    overlayBody = 'Empty state. Zero tasks recorded in this sandbox workspace.';
  } else if (filteredTasks.length === 0) {
    overlayVisible = true;
    overlayTitle = 'No tasks match active filters';
    overlayBody =
      'Toggle Status (OR) or Priority (AND) chips to broaden the topological view.';
  } else if (activeWorkspace.edgeCount === 0) {
    noticeText = 'Unlinked tasks — grouped by stage';
  } else if (filteredTasks.length < allWorkspaceTasks.length) {
    noticeText = `Filtered ${filteredTasks.length} of ${allWorkspaceTasks.length} tasks`;
  }

  // Connected nodes to selectedTaskId
  const connectedIds = new Set<string>();
  if (selectedTaskId) {
    connectedIds.add(selectedTaskId);
    layout.edges.forEach((edge) => {
      if (edge.sourceId === selectedTaskId || edge.targetId === selectedTaskId) {
        connectedIds.add(edge.sourceId);
        connectedIds.add(edge.targetId);
      }
    });
  }

  // Title collision check
  const titles = filteredTasks.map((t) => t.title || String(t.task_id));
  const hasTitleCollision = new Set(titles).size < titles.length;
  const cardNumbers = new Map(
    [...filteredTasks.map((t) => String(t.task_id))].sort().map((tid, idx) => [tid, idx + 1]),
  );

  // Canvas pointer pan handlers
  const handleCanvasPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    const target = e.target as HTMLElement | null;
    if (
      target?.closest(
        '.pipeline-node, button, a[href], input, select, textarea, [contenteditable], [role="button"]',
      )
    ) {
      return;
    }
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    setIsCanvasDragging(true);
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failure
      }
    }
  };

  const handleCanvasPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    panBy(dx, dy);
  };

  const endCanvasDrag = () => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setIsCanvasDragging(false);
  };

  const handleCanvasKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const panStep = 48;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      panBy(panStep, 0);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      panBy(-panStep, 0);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      panBy(0, panStep);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      panBy(0, -panStep);
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoomBy(1.15);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoomBy(1 / 1.15);
    } else if (e.key === '0') {
      e.preventDefault();
      fitView();
    }
  };

  const handleNodePointerDown = (e: PointerEvent<SVGGElement>, nodeLayout: PipelineNodeLayout) => {
    if (e.button !== 0 || typeof window === 'undefined') return;
    e.stopPropagation();
    const gEl = e.currentTarget;
    const tid = String(nodeLayout.task.task_id);
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const origX = nodeLayout.x;
    const origY = nodeLayout.y;
    let curX = origX;
    let curY = origY;
    const scale = viewport.scale || 1;
    let didDrag = false;
    const nodeMap = new Map(view.nodes.map((n) => [String(n.task.task_id), { ...n }]));

    const onMove = (moveEvt: globalThis.PointerEvent) => {
      const dxScreen = moveEvt.clientX - startClientX;
      const dyScreen = moveEvt.clientY - startClientY;
      if (!didDrag && Math.hypot(dxScreen, dyScreen) < 4) return;
      didDrag = true;
      suppressNextNodeClickRef.current = tid;
      gEl.classList.add('is-dragging');
      if (styles.isDragging) gEl.classList.add(styles.isDragging);
      curX = Math.round(origX + dxScreen / scale);
      curY = Math.round(origY + dyScreen / scale);
      gEl.setAttribute('transform', `translate(${curX}, ${curY})`);
      const movedNode = nodeMap.get(tid);
      if (movedNode) {
        movedNode.x = curX;
        movedNode.y = curY;
      }
      svgRef.current?.querySelectorAll('.pipeline-edge-group').forEach((edgeEl) => {
        const srcId = edgeEl.getAttribute('data-edge-source');
        const dstId = edgeEl.getAttribute('data-edge-target');
        if (srcId !== tid && dstId !== tid) return;
        const src = srcId ? nodeMap.get(srcId) : undefined;
        const dst = dstId ? nodeMap.get(dstId) : undefined;
        if (!src || !dst) return;
        const d = computeEdgePath(src, dst);
        edgeEl.querySelectorAll('path').forEach((p) => p.setAttribute('d', d));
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
      gEl.classList.remove('is-dragging');
      if (styles.isDragging) gEl.classList.remove(styles.isDragging);
      if (didDrag) {
        setNodePosition(tid, Math.round(curX / kx), Math.round(curY / ky));
        onSelectTaskWithExpand(tid);
      }
    };

    activeDragCleanupRef.current?.();
    activeDragCleanupRef.current = cleanup;

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const colDividerGap = layout.layoutMode === 'constellation' ? CONSTELLATION_COL_GAP : COL_GAP;
  const activeWsName =
    mode !== 'demo'
      ? 'Offline State Preview'
      : activeWorkspace
        ? activeWorkspace.name || activeWorkspace.workspace_id
        : 'No matching workspace';
  const activeWsCounts =
    mode !== 'demo'
      ? 'Snapshot paused'
      : activeWorkspace
        ? `${activeWorkspace.taskCount} tasks · ${activeWorkspace.edgeCount} edges`
        : '0 tasks · 0 edges';

  return (
    <Panel
      id="pipeline-graph-panel"
      className={styles.graphPanel}
      bodyClassName={styles.graphBody}
      aria-label="Pipeline graph"
    >
      <div id="pipeline-top-capsule" className={styles.toolbar} role="toolbar" aria-label="Pipeline canvas controls">
        <Btn
          id="btn-workspace-picker"
          aria-expanded={popoverOpen}
          aria-controls="pipeline-workspace-popover"
          onClick={onTogglePopover}
        >
          <span id="pipeline-active-ws-name">{activeWsName}</span>
          <Meta>
            <span id="pipeline-active-ws-counts">{activeWsCounts}</span>
          </Meta>
        </Btn>
        <div className={styles.modeSwitch}>
          <Segments
            kind="tab"
            ariaLabel="Pipeline data source mode"
            value={mode === 'demo' ? 'demo' : 'live'}
            onSelect={(next) => next !== mode && setMode(next)}
            options={[
              { value: 'demo', label: 'Snapshot', id: 'btn-mode-demo', testId: 'pipeline-mode-demo', attrs: { 'data-pipeline-mode': 'demo' } },
              { value: 'live', label: 'Live', id: 'btn-mode-live', testId: 'pipeline-mode-live', attrs: { 'data-pipeline-mode': 'live' } },
            ]}
          />
        </div>
        <Btn
          id="btn-pipeline-fit"
          data-graph-action="fit"
          aria-label="Center and auto-frame workflow graph"
          title="Center graph (0)"
          hidden={overlayVisible}
          onClick={fitView}
        >
          Center
        </Btn>
        <Btn icon aria-label="Zoom out" hidden={overlayVisible} onClick={() => zoomBy(1 / 1.15)}>
          −
        </Btn>
        <Meta className={styles.zoom}>
          <span id="pipeline-zoom-readout" aria-live="polite">{`${Math.round(viewport.scale * 100)}%`}</span>
        </Meta>
        <Btn icon aria-label="Zoom in" hidden={overlayVisible} onClick={() => zoomBy(1.15)}>
          +
        </Btn>
        <span
          className={styles.legend}
          id="pipeline-stage-legend"
          title="Drag tasks to reposition. Arrow keys pan. Plus and minus keys zoom. 0 centers."
          hidden={overlayVisible}
        >
          <span className={`${styles.legendDot} ${styles.isAmber}`} aria-hidden="true" /> Critical
          <span className={`${styles.legendDot} ${styles.isBlue}`} aria-hidden="true" /> Ready
          <span className={`${styles.legendDot} ${styles.isGreen}`} aria-hidden="true" /> Done
        </span>
      </div>
      <div
        ref={canvasRef}
        id="pipeline-flow-canvas"
        className={`pipeline-stage-canvas ${styles.pipelineStageCanvas} ${isCanvasDragging ? `is-dragging ${styles.isDragging}` : ''}`}
        tabIndex={0}
        role="region"
        aria-label="Interactive dependency-first topological pipeline canvas"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={endCanvasDrag}
        onPointerCancel={endCanvasDrag}
        onKeyDown={handleCanvasKeyDown}
      >
        <svg
          ref={svgRef}
          id="pipeline-svg"
          className={`pipeline-svg ${styles.pipelineSvg}`}
          role="group"
          aria-label="Dependency-first task topology graph"
        >
          {!overlayVisible && (
            <>
              <defs>
                <marker
                  id="pipeline-arrow-rest"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 9 5 L 0 9 z" className={`pipeline-arrow-rest ${styles.pipelineArrowRest}`} />
                </marker>
                <marker
                  id="pipeline-arrow-active"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 9 5 L 0 9 z" className={`pipeline-arrow-active ${styles.pipelineArrowActive}`} />
                </marker>
                <marker
                  id="pipeline-arrow-done"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 9 5 L 0 9 z" className={`pipeline-arrow-done ${styles.pipelineArrowDone}`} />
                </marker>
                <marker
                  id="pipeline-arrow-todo"
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 9 5 L 0 9 z" className={`pipeline-arrow-todo ${styles.pipelineArrowTodo}`} />
                </marker>
              </defs>

              <g
                ref={viewportRef}
                id="pipeline-svg-viewport"
                transform={`translate(${viewport.tx.toFixed(2)}, ${viewport.ty.toFixed(2)}) scale(${viewport.scale.toFixed(4)})`}
              >
                {view.colHeaders.map((col, idx) => (
                  <g key={`${col.depthIdx}-${col.label}`}>
                    {idx > 0 && (
                      <line
                        x1={col.x - ((NODE_W + colDividerGap) * kx - NODE_W) / 2}
                        y1={HEADER_Y}
                        x2={col.x - ((NODE_W + colDividerGap) * kx - NODE_W) / 2}
                        y2={view.height - WORLD_PAD}
                        className={`pipeline-depth-divider ${styles.pipelineDepthDivider}`}
                      />
                    )}
                    <rect
                      x={col.x}
                      y={col.y}
                      width={col.width}
                      height={HEADER_H}
                      rx={10}
                      className={`pipeline-depth-header-bg ${styles.pipelineDepthHeaderBg}`}
                    />
                    <text
                      x={col.x + 12}
                      y={col.y + 21}
                      className={`pipeline-depth-title ${styles.pipelineDepthTitle}`}
                    >
                      {col.label}
                    </text>
                    <text
                      x={col.x + col.width - 12}
                      y={col.y + 21}
                      textAnchor="end"
                      className={`pipeline-depth-count ${styles.pipelineDepthCount}`}
                    >
                      {String(col.count)}
                    </text>
                  </g>
                ))}

                <g className="pipeline-edges-layer">
                  {view.edges.map(({ sourceId, targetId, d, edgeState }) => {
                    const edgeSelected = Boolean(
                      selectedTaskId && (sourceId === selectedTaskId || targetId === selectedTaskId),
                    );
                    const edgeDimmed = Boolean(selectedTaskId && !edgeSelected);
                    const markerUrl =
                      edgeSelected || edgeState === 'critical'
                        ? 'url(#pipeline-arrow-active)'
                        : edgeState === 'done'
                          ? 'url(#pipeline-arrow-done)'
                          : edgeState === 'todo'
                            ? 'url(#pipeline-arrow-todo)'
                            : 'url(#pipeline-arrow-rest)';

                    return (
                      <g
                        key={`${sourceId}->${targetId}`}
                        className={`pipeline-edge-group ${styles.pipelineEdgeGroup}${edgeState === 'critical' ? ' is-critical' : ''}${edgeSelected ? ` is-selected ${styles.isSelected}` : ''}${edgeDimmed ? ` is-dimmed ${styles.isDimmed}` : ''}`}
                        data-edge-source={sourceId}
                        data-edge-target={targetId}
                        data-edge-state={edgeState}
                      >
                        <path d={d} className={`pipeline-edge-halo ${styles.pipelineEdgeHalo}`} />
                        <path
                          d={d}
                          className={`pipeline-edge-mid ${styles.pipelineEdgeMid}`}
                          markerEnd={markerUrl}
                        />
                        <path d={d} className={`pipeline-edge-core ${styles.pipelineEdgeCore}`} />
                      </g>
                    );
                  })}
                </g>

                <g className="pipeline-nodes-layer">
                  {view.nodes.map((nodeLayout) => {
                    const { task, stageKey, x, y, w, h } = nodeLayout;
                    const tid = String(task.task_id);
                    const priority = String(task.priority || 'medium').toLowerCase();
                    const cardNumber = hasTitleCollision ? cardNumbers.get(tid) : null;
                    const hLabel = canonicalHarnessName(String(task.harness || 'Antigravity'));
                    const hSpec = HARNESS_SPECS.find((sp) => sp.name === hLabel);
                    const hSlug = hSpec?.id || 'antigravity';
                    const harnessCls = HARNESS_ACCENT_MAP[hSlug] || '';
                    const model = hSpec?.model ?? '—';
                    const machine = HARNESS_SAMPLE[hSlug]?.machine ?? '—';
                    const depCount = Array.isArray(task.depends_on) ? task.depends_on.length : 0;
                    const hue = hueProps(hSlug);
                    const titleText = cardNumber
                      ? `#${cardNumber} ${task.title || tid}`
                      : task.title || tid;
                    const gate = gateBadgeInfo(task.gateState);
                    const gatePillW = 96;
                    const gatePillH = 20;
                    const pillW = 66;
                    const pillH = 20;
                    const ch = 10;
                    const isSelected = tid === selectedTaskId;
                    const isConnected = Boolean(
                      selectedTaskId && !isSelected && connectedIds.has(tid),
                    );
                    const polyPoints = `${ch},0 ${w},0 ${w},${h - ch} ${w - ch},${h} 0,${h} 0,${ch}`;

                    return (
                      <g
                        key={tid}
                        className={`pipeline-node ${styles.pipelineNode} ${hue.className}${isSelected ? ` is-selected ${styles.isSelected}` : ''}${isConnected ? ' is-connected' : ''}`}
                        transform={`translate(${x}, ${y})`}
                        data-task-node={tid}
                        data-stage={stageKey}
                        data-priority={priority}
                        data-harness={hue['data-harness']}
                        tabIndex={0}
                        role="button"
                        aria-pressed={isSelected}
                        aria-label={`${task.title || tid}${cardNumber ? ` · Card ${cardNumber}` : ''} · ${formatStatusLabel(task.status)}`}
                        onPointerDown={(e) => handleNodePointerDown(e, nodeLayout)}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (suppressNextNodeClickRef.current === tid) {
                            suppressNextNodeClickRef.current = null;
                            return;
                          }
                          onSelectTaskWithExpand(tid);
                          const pulse = e.currentTarget.querySelector('.pipeline-node-pulse');
                          if (
                            pulse &&
                            typeof pulse.animate === 'function' &&
                            typeof window.matchMedia === 'function' &&
                            !window.matchMedia('(prefers-reduced-motion: reduce)').matches
                          ) {
                            if (typeof pulse.getAnimations === 'function') {
                              pulse.getAnimations().forEach((anim) => anim.cancel());
                            }
                            pulse.animate(
                              [
                                { opacity: 1, transform: 'scale(1)' },
                                { opacity: 0, transform: 'scale(1.08)' },
                              ],
                              { duration: 300, easing: 'ease-out' },
                            );
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            e.stopPropagation();
                            onSelectTaskWithExpand(tid);
                          }
                        }}
                      >
                        <title>{task.title || 'Untitled task'}</title>
                        <polygon
                          points={polyPoints}
                          className={`pipeline-node-box ${styles.pipelineNodeBox}`}
                        />
                        <polygon
                          points={polyPoints}
                          className={`pipeline-node-pulse ${styles.pipelineNodePulse}`}
                          aria-hidden="true"
                        />
                        <line
                          x1={ch + 4}
                          y1={1}
                          x2={w - 6}
                          y2={1}
                          className={`pipeline-node-specular ${styles.pipelineNodeSpecular}`}
                        />
                        <rect
                          x={0}
                          y={ch + 2}
                          width={3}
                          height={h - ch - 10}
                          className={`pipeline-node-accent is-harness-${hSlug} ${styles.pipelineNodeAccent} ${harnessCls}`}
                        />
                        <circle
                          cx={18}
                          cy={18}
                          r={8}
                          className={`pipeline-harness-orb is-harness-${hSlug} ${styles.pipelineHarnessOrb} ${harnessCls}`}
                        />
                        {hSpec?.disc && (
                          <circle
                            cx={18}
                            cy={18}
                            r={7}
                            className={`pipeline-orb-disc ${styles.pipelineOrbDisc}`}
                          />
                        )}
                        {hSpec && (
                          <foreignObject x={10} y={10} width={16} height={16}>
                            <HarnessSprite harnessId={hSpec.id} state={toSpriteState(String(task.status))} size={16} />
                          </foreignObject>
                        )}
                        <text
                          x={32}
                          y={22}
                          className={`pipeline-node-harness-chip ${styles.pipelineNodeHarnessChip}`}
                        >
                          {hLabel}
                        </text>
                        <circle
                          cx={w - 13}
                          cy={16}
                          r={3.5}
                          className={`pipeline-node-priority-dot ${styles.pipelineNodePriorityDot}`}
                        />
                        <text
                          x={10}
                          y={42}
                          className={`pipeline-node-title ${styles.pipelineNodeTitle}`}
                          data-full-title={titleText}
                        >
                          {titleText}
                        </text>
                        <text
                          x={10}
                          y={80}
                          className={`pipeline-node-info ${styles.pipelineNodeInfo}`}
                        >
                          {model}
                        </text>
                        <text
                          x={10}
                          y={97}
                          className={`pipeline-node-info ${styles.pipelineNodeInfo}`}
                        >
                          {machine}
                        </text>
                        <rect
                          x={8}
                          y={h - gatePillH - 7}
                          width={gatePillW}
                          height={gatePillH}
                          rx={3}
                          className={`pipeline-node-gate-pill ${gate.cls} ${styles.pipelineNodeGatePill} ${GATE_CLASS_MAP[gate.cls]}`}
                        />
                        <text
                          x={8 + gatePillW / 2}
                          y={h - 13}
                          textAnchor="middle"
                          className={`pipeline-node-gate-text ${gate.cls} ${styles.pipelineNodeGateText} ${GATE_CLASS_MAP[gate.cls]}`}
                        >
                          {gate.shortLabel}
                        </text>
                        <rect
                          x={w - pillW - 6}
                          y={h - pillH - 7}
                          width={pillW}
                          height={pillH}
                          rx={3}
                          className={`pipeline-node-dep-pill ${styles.pipelineNodeDepPill}`}
                        />
                        <text
                          x={w - pillW / 2 - 6}
                          y={h - 13}
                          textAnchor="middle"
                          className={`pipeline-node-dep-text ${styles.pipelineNodeDepText}`}
                        >
                          {`${depCount} dep${depCount === 1 ? '' : 's'}`}
                        </text>
                      </g>
                    );
                  })}
                </g>
              </g>
            </>
          )}
        </svg>

        <div
          id="pipeline-canvas-overlay"
          className={`pipeline-canvas-overlay ${styles.pipelineCanvasOverlay}`}
          hidden={!overlayVisible}
        >
          <div
            className={`pipeline-overlay-card v4-liquid-glass hv-glass-island ${styles.pipelineOverlayCard} ${styles.v4LiquidGlass} ${styles.hvGlassIsland}`}
          >
            <h2
              id="pipeline-overlay-title"
              className={`pipeline-canvas-empty-title ${styles.pipelineCanvasEmptyTitle}`}
            >
              {overlayTitle || 'Loading workspace snapshot…'}
            </h2>
            <p
              id="pipeline-overlay-body"
              className={`pipeline-canvas-empty-body ${styles.pipelineCanvasEmptyBody}`}
            >
              {overlayBody || 'Preparing topological pipeline graph for display.'}
            </p>
            <div
              id="pipeline-overlay-actions"
              className={`pipeline-truth-actions ${styles.pipelineTruthActions}`}
              hidden={!overlayActionsVisible}
            >
              <button
                id="btn-overlay-retry"
                className={`obs-btn obs-btn-pill is-primary ${styles.obsBtn} ${styles.obsBtnPill} ${styles.isPrimary}`}
                type="button"
                onClick={refresh}
              >
                Retry snapshot
              </button>
              <button
                id="btn-overlay-demo"
                className={`obs-btn obs-btn-ghost obs-btn-pill ${styles.obsBtn} ${styles.obsBtnGhost} ${styles.obsBtnPill}`}
                type="button"
                onClick={() => setMode('demo')}
              >
                Switch to Simulated Demo
              </button>
            </div>
          </div>
        </div>
      </div>

      <div
        id="pipeline-status-indicator"
        className="sr-only"
        data-source={mode === 'demo' ? 'demo' : 'offline'}
        role="status"
        aria-live="polite"
      >
        {mode === 'demo' ? 'Active Flow' : 'Offline Preview'}
      </div>

      <div
        id="pipeline-canvas-notice"
        className={`pipeline-canvas-notice v4-liquid-glass ${styles.pipelineCanvasNotice} ${styles.v4LiquidGlass} ${noticeIsError ? 'is-error' : 'is-demo'}`}
        hidden={!noticeText}
        role="status"
        aria-live="polite"
      >
        <span id="pipeline-canvas-notice-text">{noticeText}</span>
      </div>

      <div
        id="pipeline-unlinked-ribbon"
        className={`pipeline-unlinked-ribbon ${styles.pipelineUnlinkedRibbon}`}
        data-expanded={String(unlinkedExpanded)}
        hidden={overlayVisible || layout.unlinkedTasks.length === 0}
      >
        <div
          className={`pipeline-unlinked-bar v4-liquid-glass ${styles.pipelineUnlinkedBar} ${styles.v4LiquidGlass}`}
        >
          <button
            id="btn-toggle-unlinked"
            className={`pipeline-unlinked-toggle ${styles.pipelineUnlinkedToggle}`}
            type="button"
            aria-expanded={unlinkedExpanded}
            aria-controls="pipeline-unlinked-list"
            onClick={toggleUnlinked}
          >
            <span id="pipeline-unlinked-summary">
              {`Unlinked tasks (${layout.unlinkedTasks.length})`}
            </span>
            <span className={`pipeline-unlinked-hint ${styles.pipelineUnlinkedHint}`}>
              Isolated from dependency chain
            </span>
            <svg
              className="pipeline-unlinked-chevron"
              width="14"
              height="14"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M4 10L8 6L12 10"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
        <div
          id="pipeline-unlinked-list"
          className={`pipeline-unlinked-drawer ${styles.pipelineUnlinkedDrawer}`}
          hidden={!unlinkedExpanded}
          role="list"
          aria-label="Unlinked workspace tasks"
        >
          {layout.unlinkedTasks.map((task) => {
            const tid = String(task.task_id);
            const stage = mapTaskStage(task.status);
            const dotCls =
              stage === 'done'
                ? `is-green ${styles.isGreen}`
                : stage === 'active'
                  ? `is-amber ${styles.isAmber}`
                  : `is-blue ${styles.isBlue}`;
            return (
              <button
                key={tid}
                type="button"
                className={`pipeline-unlinked-chip ${styles.pipelineUnlinkedChip}`}
                data-unlinked-task={tid}
                aria-pressed={tid === selectedTaskId}
                onClick={() => onSelectTaskWithExpand(tid)}
              >
                <span className={`legend-dot ${styles.legendDot} ${dotCls}`} />
                <span className="pipeline-unlinked-chip-title">{task.title || tid}</span>
              </button>
            );
          })}
        </div>
      </div>

    </Panel>
  );
}
