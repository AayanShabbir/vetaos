import {
  parseWorkspaceReadRequest,
  parseWorkspaceReadResult,
  type WorkspaceReadRequest,
  type WorkspaceReadResult,
} from '../workspace/readContract';

type DesktopWorkspaceBridge = {
  listWorkspaces: (request: WorkspaceReadRequest) => Promise<unknown>;
};

declare global {
  interface Window {
    vetaosDesktop?: DesktopWorkspaceBridge;
  }
}

export function hasDesktopWorkspaceBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = window.vetaosDesktop;
  return Boolean(bridge && typeof bridge.listWorkspaces === 'function');
}

export async function readDesktopWorkspaces(): Promise<WorkspaceReadResult | null> {
  if (!hasDesktopWorkspaceBridge()) return null;
  const bridge = window.vetaosDesktop;
  if (!bridge) return null;
  try {
    const request = parseWorkspaceReadRequest({ operation: 'listWorkspaces' });
    const raw = await bridge.listWorkspaces(request);
    const serialized = JSON.stringify(raw);
    if (typeof serialized !== 'string') return { state: 'unavailable' };
    return parseWorkspaceReadResult(serialized);
  } catch {
    return { state: 'unavailable' };
  }
}
