/** A place on the map. The map is WORLD wide and high; the screen shows a part of it. */
export interface Place {
  x: number;
  y: number;
}

export const WORLD = { width: 1600, height: 1000 };

/** A number from 0 to 1 that depends on the text alone. */
export function hash(text: string): number {
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  }
  value ^= value >>> 15;
  return ((Math.imul(value, 2246822519) >>> 0) % 100_000) / 100_000;
}

/** The name of each Knowledge tab, by its anchor id. */
export const KNOWLEDGE_TAB_LABELS: Record<string, string> = {
  'knowledge-tab-graph': 'Graph',
  'knowledge-tab-outline': 'Outline',
  'knowledge-tab-properties': 'Properties',
};

export type KnowledgePaneId = 'graph' | 'outline' | 'properties';

export function knowledgeTabId(pane: KnowledgePaneId): string {
  return `knowledge-tab-${pane}`;
}

export function knowledgeDocAnchorId(docId: string): string {
  return `knowledge-doc-${docId}`;
}

export const noteIdOf = (anchorId: string) => anchorId.replace(/^knowledge-doc-/, '');

/** A place on the map for a note with no topic and no neighbour to stand beside. The same id always gets the same place. */
export function knowledgeAnchorForId(id: string): Place {
  return { x: Math.round(hash(id) * WORLD.width), y: Math.round(hash(`${id}/y`) * WORLD.height) };
}

/** Human-readable label for any Knowledge anchor id. Never returns a raw id. */
export function knowledgeLabelForId(id: string): string {
  const tab = KNOWLEDGE_TAB_LABELS[id];
  if (tab) return tab;
  const clean = id
    .replace(/^knowledge-/, '')
    .replace(/-/g, ' ')
    .trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Knowledge';
}
