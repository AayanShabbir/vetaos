import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Read from disk: the test runner empties CSS module imports.
const root = 'src/stations/engine';
const sources = Object.fromEntries(
  (readdirSync(root, { recursive: true }) as string[])
    .filter((path) => !path.startsWith('__tests__') && /\.(tsx|module\.css)$/.test(path))
    .map((path) => [path, readFileSync(`${root}/${path}`, 'utf8')]),
);

/**
 * Tabs use the kit's `Btn` and `Panel`. These are the hand-drawn exceptions: whole rows, chips,
 * graph nodes and markers, which are not buttons or panels in shape. Raise a number only for one of those.
 */
const BUTTONS: Record<string, number> = {
  'map/EngineMapView.tsx': 2, // place header and agent card
  'overview/EarthGlobe.tsx': 3, // markers on the globe
  'overview/parts/OverviewWorkstreamsCard.tsx': 1, // table header cell
  'overview/parts/RunningNow.tsx': 1, // task row
  'overview/parts/TokenHeatmap.tsx': 1, // day cell
  'pipelines/parts/PipelineCanvas.tsx': 2, // unlinked toggle and chip
  'pipelines/parts/PipelineTaskInspector.tsx': 2, // dependency rows
  'pipelines/parts/RunTimeline.tsx': 1, // timeline row
  'plan/EnginePlanView.tsx': 1, // role group header
  'shared/EngineStatusBar.tsx': 2, // status bar items
  'shared/FlowGraph.tsx': 4, // graph node, lane head, strip chip and rail row
  'workspaces/EngineWorkspacesView.tsx': 1, // recent run row
};
const PANEL_CUTS: Record<string, number> = {
  'approval/EngineApprovalView.module.css': 1, // terminal
  'map/EngineMapView.module.css': 2, // machine column and agent card
  'pipelines/EnginePipelinesView.module.css': 1, // workspace list frame
  'shared/FlowGraph.module.css': 1, // graph card
  'workspaces/EngineWorkspacePanel.module.css': 1, // workspace frame
};

function counts(extension: string, pattern: RegExp) {
  return Object.fromEntries(
    Object.entries(sources)
      .filter(([path]) => path.endsWith(extension))
      .map(([path, text]) => [path, text.match(pattern)?.length ?? 0] as const)
      .filter(([, n]) => n > 0),
  );
}

describe('Engine tabs draw with the kit', () => {
  it('has no new hand-drawn button', () => {
    expect(counts('.tsx', /<button\b/g)).toEqual(BUTTONS);
  });

  it('has no new hand-drawn panel frame', () => {
    expect(counts('.css', /var\(--cut-panel\)/g)).toEqual(PANEL_CUTS);
  });
});
