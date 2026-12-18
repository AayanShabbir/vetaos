import { lifeAnchor, type LifeBand, type LifeLatLon } from '../../shell/planetAnchor';

/** Physical Saturn reference constants (NASA Saturn Fact Sheet; static label values). */
export const SATURN_FACTS = {
  orbitalDistance: '9.537 AU',
  equatorialRadius: '60,268 km',
  orbitalPeriod: '29.457 yr',
  cassiniDivision: '≈ 4,800 km',
} as const;

/** Pill text for each Knowledge inspector tab, keyed by tab anchor id. */
export const KNOWLEDGE_TAB_LABELS: Record<string, string> = {
  'knowledge-tab-graph': 'Graph',
  'knowledge-tab-outline': 'Outline',
  'knowledge-tab-properties': 'Properties',
};

const TAB_ANCHORS: Record<string, LifeLatLon> = {
  'knowledge-tab-graph': { lat: 30, lon: 0 },
  'knowledge-tab-outline': { lat: 0, lon: 60 },
  'knowledge-tab-properties': { lat: -28, lon: 120 },
};

const DOC_BAND: LifeBand = { lat0: 24, lat1: 50 };
const DEFAULT_BAND: LifeBand = { lat0: -14, lat1: 3 };

export type KnowledgePaneId = 'graph' | 'outline' | 'properties';

export function knowledgeTabId(pane: KnowledgePaneId): string {
  return `knowledge-tab-${pane}`;
}

export function knowledgeDocAnchorId(docId: string): string {
  return `knowledge-doc-${docId}`;
}

export function knowledgeAnchorForId(id: string): LifeLatLon {
  const tab = TAB_ANCHORS[id];
  if (tab) return tab;
  if (id.startsWith('knowledge-doc-')) {
    return lifeAnchor(id, DOC_BAND);
  }
  return lifeAnchor(id, DEFAULT_BAND);
}

/** Human-readable label for any Knowledge anchor id. Never returns a raw id. */
export function knowledgeLabelForId(id: string): string {
  const tab = KNOWLEDGE_TAB_LABELS[id];
  if (tab) return tab;
  const clean = id.replace(/^knowledge-/, '').replace(/-/g, ' ').trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Knowledge';
}
