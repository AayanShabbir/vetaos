import { DOC_COLOR_LITERALS } from '../tokens/docLiterals';

export type KnowledgeDocType =
  | 'specs'
  | 'decisions'
  | 'design-systems'
  | 'research'
  | 'notes';

export type KnowledgeFolderFilter = 'all' | KnowledgeDocType;
export type KnowledgePaneId = 'graph' | 'outline' | 'properties';

export interface KnowledgeSection {
  heading: string;
  paragraphs: readonly string[];
  bullets?: readonly string[];
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  shortTitle: string;
  type: KnowledgeDocType;
  typeLabel: string;
  tags: readonly string[];
  links: readonly string[];
  authority: string;
  scope: string;
  sections: readonly KnowledgeSection[];
}

export const KNOWLEDGE_SNAPSHOT_DATE = '2026-11-27';
export const KNOWLEDGE_SNAPSHOT_CREATED = '2026-11-01';

export const SAVANT_STRIP_IDS: readonly string[] = [
  'savant-knowledge-dep-surface',
  'savant-researcher-audit',
  'savant-checker-audit',
  'savant-abilities-completion',
] as const;

export const KNOWLEDGE_FOLDERS: readonly { type: KnowledgeDocType; label: string }[] = [
  { type: 'specs', label: 'Specs' },
  { type: 'decisions', label: 'Decisions' },
  { type: 'design-systems', label: 'Design systems' },
  { type: 'research', label: 'Research' },
  { type: 'notes', label: 'Notes' },
] as const;

export const OLYMPUS_META_MAP: Record<string, { title: string; meta: string }> = {
  'savant-knowledge-dep-surface': {
    title: 'Knowledge Graph',
    meta: 'Example entry · counts not read in this build · read-only',
  },
  'savant-checker-audit': {
    title: 'Savant Olympus Console · MCP Bridges 8091–8095',
    meta: 'Olympus Electron/WebView control console · Workspace, Abilities, Context, KG quorum telemetry',
  },
  'savant-abilities-completion': {
    title: 'Savant Abilities :8092 · Lazy Repo Bindings',
    meta: 'Example entry · tool schemas load when they are asked for',
  },
  'savant-researcher-audit': {
    title: 'Savant Context AST :8093 · Symbol & Vector Index',
    meta: 'Example entry · symbol lookup and vector search over notes and code',
  },
};

export const KNOWLEDGE_DOCS: readonly KnowledgeDoc[] = [
  {
    id: 'vetaos-design-system',
    title: 'VetaOS Design System Manual',
    shortTitle: 'Design System',
    type: 'design-systems',
    typeLabel: 'Design systems',
    tags: ['#liquid-glass', '#wcag-aa', '#optics'],
    links: [
      'liquid-glass-formula',
      'machado-shape-color',
      'geist-type-ramp',
      'zero-row-blur',
      'prism-dock-nav',
    ],
    authority: 'DESIGN-SYSTEM.md',
    scope: 'Hybrid Engine HUD and Apple dark station design',
    sections: [
      {
        heading: 'Current design direction',
        paragraphs: [
          'VetaOS uses a hybrid design. Engine is a holographic HUD cockpit with Geist typography, chamfered geometry and cyan interaction accents. The other stations use a native macOS dark appearance, liquid glass windows and a blurred nebula backdrop.',
        ],
        bullets: [
          'Engine uses a dense cockpit layout with a left rail, right context rail and bottom status bar.',
          'Nine harnesses are drawn as animated sprites inside stateful holographic orb rings.',
        ],
      },
    ],
  },
  {
    id: 'liquid-glass-formula',
    title: 'Apple Liquid Glass and Engine HUD Rim',
    shortTitle: 'Liquid Glass',
    type: 'research',
    typeLabel: 'Research',
    tags: ['#liquid-glass', '#optics'],
    links: [
      'vetaos-design-system',
      'zero-row-blur',
      'apple-hig-contrast',
      'orbital-earth-disclosure',
    ],
    authority: 'Vetaos.pen Holographic Optics Notes',
    scope: 'Apple station vibrancy and Engine HUD glass rim',
    sections: [
      {
        heading: 'Materials by Station',
        paragraphs: [
          'Apple stations use liquid glass and vibrancy. Engine uses a distinct holographic HUD with a glass rim.',
        ],
        bullets: [
          'Apple station surfaces use translucent materials and vibrancy.',
          'Automatic solid fallback under prefers-reduced-transparency: reduce.',
          'Engine panels use a restrained glass rim.',
        ],
      },
    ],
  },
  {
    id: 'machado-shape-color',
    title: 'Machado-2009 Shape + Color Rule',
    shortTitle: 'Shape + Color',
    type: 'decisions',
    typeLabel: 'Decisions',
    tags: ['#wcag-aa', '#optics'],
    links: ['vetaos-design-system', 'apple-hig-contrast', 'kahn-dag-ordering'],
    authority: 'VetaOS Design Decisions Log',
    scope: 'Colorblind-safe 4-cue Holographic HUD status vocabulary',
    sections: [
      {
        heading: 'Shape + Glyph + Label Invariant',
        paragraphs: [
          'Machado-2009 deuteranopia/protanopia simulation confirms that hue alone cannot safely distinguish working, idle, attention, and offline states.',
        ],
        bullets: [
          `● Working (${DOC_COLOR_LITERALS.working}) = active / running.`,
          `○ Idle (${DOC_COLOR_LITERALS.idle}) = standby / queued.`,
          `▲ Attention (${DOC_COLOR_LITERALS.attention}) = blocked / stale / warning.`,
          `⊘ Offline (${DOC_COLOR_LITERALS.offline}) = unavailable / halted.`,
        ],
      },
    ],
  },
  {
    id: 'kahn-dag-ordering',
    title: 'Kahn Topological DAG Ordering',
    shortTitle: 'Kahn DAG',
    type: 'specs',
    typeLabel: 'Specs',
    tags: ['#dag-topology', '#provenance'],
    links: ['machado-shape-color', 'zero-row-blur', 'prism-dock-nav'],
    authority: 'Spatial Pipelines Architecture Spec',
    scope: 'Depth-layered topological layout, >= 48px gutters & critical paths',
    sections: [
      {
        heading: 'Deterministic Dependency Layering',
        paragraphs: [
          'Connected tasks are layered by Kahn topological depth with >= 48px column gutters so upstream roots sit left and downstream leaves sit right, connected by 3-layer fiber-optic cubic-Bezier conduits.',
        ],
        bullets: [
          'OR-within-status and AND-across-priority faceted filtering.',
          'Zero-edge workspaces automatically fall back to a >= 48px-gutter stage constellation.',
          'Pointer-capture guard keeps node buttons and controls clickable during canvas pan.',
        ],
      },
    ],
  },
  {
    id: 'loopback-bridge-contract',
    title: 'Loopback Bridge Security Contract',
    shortTitle: 'Loopback Guard',
    type: 'specs',
    typeLabel: 'Specs',
    tags: ['#security', '#provenance'],
    links: ['orbital-earth-disclosure', 'vetaos-design-system'],
    authority: 'server.py Security Invariants',
    scope: '127.0.0.1 / localhost / ::1 binding & GET/HEAD static allowlist',
    sections: [
      {
        heading: 'Strict Loopback & Pure-Design Isolation',
        paragraphs: [
          'The local development server enforces strict loopback Host and Origin validation and rejects mutating HTTP verbs. During pure-design phases, client scripts make zero backend API calls.',
        ],
        bullets: [
          'Rejects malformed or external Host headers with 400/403.',
          'All dynamic DOM rendering uses textContent and createElementNS.',
          'Zero external CDN font or asset requests.',
        ],
      },
    ],
  },
  {
    id: 'prism-dock-nav',
    title: 'macOS Dock Navigation',
    shortTitle: 'macOS Dock',
    type: 'decisions',
    typeLabel: 'Decisions',
    tags: ['#liquid-glass', '#optics'],
    links: ['vetaos-design-system', 'kahn-dag-ordering', 'geist-type-ramp'],
    authority: 'Shell Layout Decision #16',
    scope: 'Bottom-center macOS-style Dock with magnification',
    sections: [
      {
        heading: 'Dock Navigation',
        paragraphs: [
          'The bottom-center macOS-style Dock switches stations and magnifies icons near the pointer.',
        ],
        bullets: [
          'Keyboard shortcuts 1–6 switch tabs immediately.',
          'W3C APG horizontal tablist arrow-key navigation with roving tabindex.',
          'Zero duplicate OS docks or fake macOS menu bars.',
        ],
      },
    ],
  },
  {
    id: 'apple-hig-contrast',
    title: 'Material & Surface Contrast Study',
    shortTitle: 'WCAG Contrast',
    type: 'research',
    typeLabel: 'Research',
    tags: ['#wcag-aa', '#liquid-glass'],
    links: ['liquid-glass-formula', 'machado-shape-color', 'geist-type-ramp'],
    authority: 'WCAG 2.x Contrast Verification',
    scope: 'Composited glass luminance over Hubble backdrop & light daylight surfaces',
    sections: [
      {
        heading: 'Worst-Case Atmospheric Scrim Floors',
        paragraphs: [
          `All text tokens are verified against worst-case composited backdrops (sunlit Earth ${DOC_COLOR_LITERALS.sunlitEarth}, hv-surface ${DOC_COLOR_LITERALS.hvSurface}, and light midtone ${DOC_COLOR_LITERALS.lightMidtone}) to maintain >= 4.5:1 AA contrast.`,
        ],
        bullets: [
          'Dark Crystal primary text: >= 4.5:1 WCAG AA pass.',
          'Light theme primary text: 11.63:1 contrast ratio.',
          `Non-text borders and ${DOC_COLOR_LITERALS.focusRing} focus rings exceed 3.0:1 across both themes.`,
        ],
      },
    ],
  },
  {
    id: 'orbital-earth-disclosure',
    title: 'Engine Earth Map Disclosure',
    shortTitle: 'Engine Earth Map',
    type: 'notes',
    typeLabel: 'Notes',
    tags: ['#orbital-earth', '#provenance'],
    links: ['liquid-glass-formula', 'loopback-bridge-contract'],
    authority: 'PROVENANCE.md & HARNESS_PROVENANCE',
    scope: 'Illustrative city anchors, live SVG tethers & unmapped local operators',
    sections: [
      {
        heading: 'Honest Geographic Grounding',
        paragraphs: [
          'Cloud harnesses pin to illustrative corporate headquarters or public facility cities with living SVG energy tethers, while OpenCode and GrokBot remain intentionally unmapped local/private runtimes.',
        ],
        bullets: [
          'Arcs carry explicit disclosure: Illustrative orbital arc (anchor only — no live traffic).',
          'The Earth map is one view within Engine, not a backdrop for every station.',
        ],
      },
    ],
  },
  {
    id: 'geist-type-ramp',
    title: 'Geist Dense Cockpit Type Ramp',
    shortTitle: 'Geist Ramp',
    type: 'design-systems',
    typeLabel: 'Design systems',
    tags: ['#wcag-aa', '#optics'],
    links: ['vetaos-design-system', 'prism-dock-nav', 'apple-hig-contrast'],
    authority: 'Typography & Density Grammar',
    scope: '24 / 16 / 13 / 11 cockpit scale, sentence case & tabular-nums',
    sections: [
      {
        heading: 'Compact Readability Without Whitespace Waste',
        paragraphs: [
          'Dense tables and telemetry strips lock to sentence-case labels, 28px compact rows, and tabular-nums alignment so numerical columns never jitter on updates.',
        ],
        bullets: [
          'Cockpit scale: 24px metrics, 16px panel headers, 13px body, 11px micro.',
          'Reader scale: 32px hero, 20px heading, 15px prose, 12px caption.',
          'Self-hosted WOFF2 fonts with zero external requests.',
        ],
      },
    ],
  },
  {
    id: 'zero-row-blur',
    title: 'Glass Material Performance',
    shortTitle: 'Glass Performance',
    type: 'notes',
    typeLabel: 'Notes',
    tags: ['#liquid-glass', '#dag-topology'],
    links: ['vetaos-design-system', 'liquid-glass-formula', 'kahn-dag-ordering'],
    authority: 'Compositor Performance Note',
    scope: 'Two-tier material separation for WebGL & scroll performance',
    sections: [
      {
        heading: 'Materials and Rendering',
        paragraphs: [
          'Apple stations use liquid glass with vibrancy; Engine uses a HUD glass rim. Dense content stays readable on solid surfaces.',
        ],
        bullets: [
          'Zero backdrop-filter on .dense-row, .harness-row, .fleet-row, .overview-row, or .knowledge-row.',
          'Animations restricted to transform and opacity with 140ms/180ms/250ms damped timing.',
        ],
      },
    ],
  },
  {
    id: 'savant-knowledge-dep-surface',
    title: 'Savant Knowledge Graph Dependency Surface',
    shortTitle: 'Savant Graph :8094',
    type: 'specs',
    typeLabel: 'Specs',
    tags: ['#savant-kg', '#dag-topology'],
    links: ['savant-abilities-completion', 'savant-researcher-audit', 'savant-checker-audit'],
    authority: 'Savant/KNOWLEDGE-DEP-SURFACE.md',
    scope: 'savant-knowledge-mcp (:8094) -> savant-server (:8090) -> PostgreSQL 17 & pgvector',
    sections: [
      {
        heading: 'Live Ecosystem Graph Topology',
        paragraphs: [
          'Documents how the Savant Knowledge Graph MCP bridge (:8094) composes Savant Server (:8090), Node.js Gateway (:3100), PostgreSQL 17 + pgvector, Quorum Consensus, and Tiered Hybrid Memory.',
        ],
        bullets: [
          'savant-knowledge-mcp :8094 depends_on savant-server :8090.',
          'Savant Ecosystem uses Quorum Consensus and Tiered Hybrid Memory.',
          'Explicit consumption edges track Savant Olympus, Quorum, and Hermes profiles.',
        ],
      },
    ],
  },
  {
    id: 'savant-abilities-completion',
    title: 'Savant Abilities On-Demand Linking',
    shortTitle: 'Savant Abilities',
    type: 'decisions',
    typeLabel: 'Decisions',
    tags: ['#savant-kg', '#wcag-aa'],
    links: ['savant-knowledge-dep-surface', 'savant-checker-audit'],
    authority: 'Savant/savant-abilities-completion.md',
    scope: 'DRY policy assets & strict on-demand repo binding (fewer prompt tokens)',
    sections: [
      {
        heading: 'Shared Operational Policies & Lazy Repo Binding',
        paragraphs: [
          'Moved the fleet personas onto shared single-source policy assets (reporting, evidence, communications, knowledge, operations) and moved repo constraints to strict on-demand repo_id binding.',
        ],
        bullets: [
          'The plain persona prompt is shorter. The size is not measured in this build.',
          'Explicit repo_id still resolves full repo rules (designer+repo.vetaos) only when scoped.',
        ],
      },
    ],
  },
  {
    id: 'savant-researcher-audit',
    title: 'Savant Context & MCP Timeout Audit',
    shortTitle: 'Context MCP Audit',
    type: 'research',
    typeLabel: 'Research',
    tags: ['#savant-kg', '#provenance'],
    links: ['savant-knowledge-dep-surface', 'savant-checker-audit'],
    authority: 'Savant/AUDIT-researcher.md',
    scope: 'Multi-stage semantic + AST + CodeGraph search fan-out diagnosis',
    sections: [
      {
        heading: 'Cartesian Graph Fan-Out Root Cause',
        paragraphs: [
          'Audits /api/context/research across pgvector semantic search, SQLite AST search, memory banks, and worker timeouts.',
        ],
        bullets: [
          'Explicit canonical repo scoping avoids Cartesian ThreadPool fan-out across indexed repos.',
          'MCP bridges occupy 127.0.0.1:8091–8095 (workspace, abilities, context, knowledge, reminders).',
        ],
      },
    ],
  },
  {
    id: 'savant-checker-audit',
    title: 'Savant Fleet Verification Audit',
    shortTitle: 'Checker Audit',
    type: 'notes',
    typeLabel: 'Notes',
    tags: ['#savant-kg', '#provenance'],
    links: ['savant-knowledge-dep-surface', 'savant-abilities-completion', 'savant-researcher-audit'],
    authority: 'Savant/AUDIT-checker.md',
    scope: 'Verified bridges 8091–8095, X-App-Name gate, and ctx_ Postgres counts',
    sections: [
      {
        heading: 'Adversarial Runtime Verification Ledger',
        paragraphs: [
          'Independent cross-check of SSE MCP bridges (:8091–:8095), X-App-Name header gating on :8090, and Postgres ctx_repos / ctx_files / ctx_chunks posture.',
        ],
        bullets: [
          'Example baseline: counts are not read in this build.',
          'Zero container shadow conflicts on ports 8091–8095.',
        ],
      },
    ],
  },
];

export function knowledgeEdgeCount(docs: readonly KnowledgeDoc[] = KNOWLEDGE_DOCS): number {
  const ids = new Set(docs.map((doc) => doc.id));
  const seen = new Set<string>();
  docs.forEach((doc) => {
    doc.links.forEach((id) => {
      if (!ids.has(id) || id === doc.id) return;
      seen.add([doc.id, id].sort().join('--'));
    });
  });
  return seen.size;
}

export function knowledgeDocById(id: string): KnowledgeDoc | null {
  return KNOWLEDGE_DOCS.find((doc) => doc.id === id) ?? null;
}

export function getFilteredKnowledgeDocs(
  query: string,
  type: KnowledgeFolderFilter,
  tag: string | null,
): KnowledgeDoc[] {
  const q = query.trim().toLowerCase();
  const list = KNOWLEDGE_DOCS.filter((doc) => {
    if (type !== 'all' && doc.type !== type) return false;
    if (tag && !doc.tags.includes(tag)) return false;
    if (!q) return true;
    const blob = `${doc.title} ${doc.typeLabel} ${doc.scope} ${doc.authority} ${doc.tags.join(' ')} ${doc.sections
      .map((sec) => `${sec.heading} ${sec.paragraphs.join(' ')} ${(sec.bullets ?? []).join(' ')}`)
      .join(' ')}`.toLowerCase();
    return blob.includes(q);
  });
  list.sort((a, b) => b.links.length - a.links.length);
  return list;
}

export function knowledgeNeighbors(
  doc: KnowledgeDoc,
  universe: readonly KnowledgeDoc[],
): KnowledgeDoc[] {
  const ids = new Set(universe.map((item) => item.id));
  const neighborIds = new Set<string>();
  doc.links.forEach((id) => {
    if (ids.has(id)) neighborIds.add(id);
  });
  universe.forEach((item) => {
    if (item.id !== doc.id && item.links.includes(doc.id)) {
      neighborIds.add(item.id);
    }
  });
  const nodes: KnowledgeDoc[] = [doc];
  neighborIds.forEach((id) => {
    const found = universe.find((item) => item.id === id);
    if (found) nodes.push(found);
  });
  return nodes.slice(0, 30);
}

export function knowledgeBacklinks(doc: KnowledgeDoc): KnowledgeDoc[] {
  const incoming = KNOWLEDGE_DOCS.filter(
    (item) => item.id !== doc.id && item.links.includes(doc.id),
  );
  return incoming.length
    ? incoming
    : KNOWLEDGE_DOCS.filter((item) => doc.links.includes(item.id));
}

export function backlinkSnippet(doc: KnowledgeDoc): string {
  const para = doc.sections[0]?.paragraphs[0] ?? doc.scope ?? '';
  const sentence = (para.match(/^[\s\S]*?[.!?](?=\s|$)/) ?? [para])[0];
  return [sentence, doc.scope ?? ''].find((t) => Boolean(t) && t.length <= 48) ?? '';
}

export function olympusStageForDoc(docId: string): { title: string; meta: string } {
  return (
    OLYMPUS_META_MAP[docId] ?? {
      title: 'Knowledge Graph',
      meta: 'Example entry · counts not read in this build · read-only',
    }
  );
}
