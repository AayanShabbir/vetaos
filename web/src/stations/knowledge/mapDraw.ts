import type { Ink } from '../../components/deck/canvas';
import { WORLD, type Place } from './knowledgeAnchor';
import type { Contour } from './mapLayout';
import { ageOf, nameOf, type Note, type VaultIndex } from './vault';

export interface Camera {
  /** The point of the map in the middle of the view. */
  x: number;
  y: number;
  scale: number;
}

export interface View {
  width: number;
  height: number;
}

/** The shape says what a note is, the state says whether it can be trusted. */
type Shape = 'note' | 'decision' | 'loose';
type CheckState = 'checked' | 'stale' | 'undated';

export interface MapNode {
  note: Note;
  x: number;
  y: number;
  size: number;
  shape: Shape;
  state: CheckState;
  topic: boolean;
  labelRank: number;
}

export interface MapModel {
  nodes: readonly MapNode[];
  byId: ReadonlyMap<string, MapNode>;
  /** Pairs of places: x1, y1, x2, y2. */
  inside: readonly number[];
  across: readonly number[];
  land: readonly { level: number; path: Path2D }[];
}

export const TOP_LEVEL = 5;

export function buildModel(
  index: VaultIndex,
  places: ReadonlyMap<string, Place>,
  contours: readonly Contour[],
  limit: number,
): MapModel {
  const { vault, near } = index;
  const heads = new Set(
    index.topics.map(({ name, notes }) => {
      const named = notes.find((note) => note.title === name);
      return (
        named ?? notes.reduce((a, b) => (near.get(b.id)!.size > near.get(a.id)!.size ? b : a))
      ).id;
    }),
  );
  const nodes = vault.notes.map((note): MapNode => {
    const at = places.get(note.id)!;
    const size = near.get(note.id)!.size;
    const age = ageOf(note, vault.today);
    const shape: Shape = size === 0 ? 'loose' : note.kind === 'decision' ? 'decision' : 'note';
    const state: CheckState = age === null ? 'undated' : age > limit ? 'stale' : 'checked';
    const topic = heads.has(note.id);
    return { note, ...at, size, shape, state, topic, labelRank: topic ? 1000 : size };
  });
  const byId = new Map(nodes.map((node) => [node.note.id, node]));
  const inside: number[] = [];
  const across: number[] = [];
  for (const node of nodes) {
    for (const id of node.note.links) {
      const other = byId.get(id);
      if (!other || other === node) continue;
      (other.note.topic === node.note.topic ? inside : across).push(
        node.x,
        node.y,
        other.x,
        other.y,
      );
    }
  }
  return { nodes, byId, inside, across, land: contours.map(pathOf) };
}

function pathOf({ level, loops }: Contour) {
  const path = new Path2D();
  for (const loop of loops) {
    const last = loop[loop.length - 1]!;
    path.moveTo((last.x + loop[0]!.x) / 2, (last.y + loop[0]!.y) / 2);
    loop.forEach((point, i) => {
      const next = loop[(i + 1) % loop.length]!;
      path.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
    });
    path.closePath();
  }
  return { level, path };
}

export function fitCamera({ width, height }: View): Camera {
  return {
    x: WORLD.width / 2,
    y: WORLD.height / 2,
    scale: Math.max(0.1, Math.min((width - 16) / WORLD.width, (height - 16) / WORLD.height)),
  };
}

export const toScreen = (camera: Camera, view: View, at: Place): Place => ({
  x: (at.x - camera.x) * camera.scale + view.width / 2,
  y: (at.y - camera.y) * camera.scale + view.height / 2,
});

export const toWorld = (camera: Camera, view: View, at: Place): Place => ({
  x: (at.x - view.width / 2) / camera.scale + camera.x,
  y: (at.y - view.height / 2) / camera.scale + camera.y,
});

/** Half the side of a mark in pixels. Marks grow slower than the map, so a close look is not crowded. */
export function halfOf(node: MapNode, scale: number): number {
  const base = node.topic ? 4.4 : node.size > 4 ? 1.9 + Math.sqrt(node.size) * 0.22 : 1.15;
  const grown = base * Math.sqrt(Math.max(0.7, scale));
  return node.shape !== 'note' ? Math.max(2.6, grown * 1.5) : grown;
}

type Context = CanvasRenderingContext2D;

const diamond = (context: Context, x: number, y: number, r: number) => {
  context.moveTo(x, y - r);
  context.lineTo(x + r, y);
  context.lineTo(x, y + r);
  context.lineTo(x - r, y);
  context.closePath();
};

function addMark(context: Context, node: MapNode, x: number, y: number, half: number) {
  if (node.shape === 'decision') diamond(context, x, y, half + 0.6);
  else if (node.shape === 'loose') {
    context.moveTo(x - half, y - half);
    context.lineTo(x + half, y + half);
    context.moveTo(x + half, y - half);
    context.lineTo(x - half, y + half);
  } else if (node.state === 'stale') {
    const h = Math.max(1.5, half);
    context.rect(x - h, y - h, h * 2, h * 2);
  } else context.rect(x - half, y - half, half * 2, half * 2);
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const clash = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** Whether a straight line runs through a box. */
export function crosses(box: Box, a: Place, b: Place): boolean {
  let from = 0;
  let to = 1;
  for (const [start, step, low, high] of [
    [a.x, b.x - a.x, box.x, box.x + box.w],
    [a.y, b.y - a.y, box.y, box.y + box.h],
  ] as const) {
    if (step === 0) {
      if (start < low || start > high) return false;
      continue;
    }
    const one = (low - start) / step;
    const two = (high - start) / step;
    from = Math.max(from, Math.min(one, two));
    to = Math.min(to, Math.max(one, two));
  }
  return from <= to;
}

const TEXT = 12;
const LINE = 16;

/** A name as it stands on the map. Topics are larger and carry their number of notes. */
export interface Label {
  box: Box;
  text: string;
  count?: string;
  topic: boolean;
}

const fontOf = (topic: boolean, font: string) =>
  `${topic ? 500 : 400} ${topic ? TEXT + 2 : TEXT}px ${font}`;

function writeLabel(context: Context, ink: Ink, font: string, label: Label, color: string) {
  const { box, text, count, topic } = label;
  context.globalAlpha = 0.86;
  context.fillStyle = ink.panel;
  context.fillRect(box.x, box.y, box.w, box.h);
  context.globalAlpha = 1;
  context.font = fontOf(topic, font);
  context.fillStyle = color;
  context.fillText(text, box.x + 4, box.y + box.h / 2 + 0.5);
  if (!count) return;
  const wide = context.measureText(text).width;
  context.fillStyle = ink.second;
  context.fillText(count, box.x + 4 + wide, box.y + box.h / 2 + 0.5);
}

/** The first free place beside a mark: right, left, under, over. */
function findRoom(
  taken: readonly Box[],
  x: number,
  y: number,
  half: number,
  w: number,
  view: View,
): Box | null {
  const gap = half + 4;
  const tries: Box[] = [
    { x: x + gap, y: y - LINE / 2, w, h: LINE },
    { x: x - gap - w, y: y - LINE / 2, w, h: LINE },
    { x: x - w / 2, y: y + gap, w, h: LINE },
    { x: x - w / 2, y: y - gap - LINE, w, h: LINE },
  ];
  return (
    tries.find(
      (box) =>
        box.x >= 4 &&
        box.y >= 4 &&
        box.x + box.w <= view.width - 4 &&
        box.y + box.h <= view.height - 4 &&
        !taken.some((other) => clash(box, other)),
    ) ?? null
  );
}

/** The ground: contours, links, marks and names. Drawn again only when the camera or the notes change. */
export function drawGround(
  context: Context,
  ink: Ink,
  ratio: number,
  font: string,
  model: MapModel,
  camera: Camera,
  view: View,
  {
    quiet,
    topicCounts,
    covered = [],
  }: {
    quiet: boolean;
    topicCounts: ReadonlyMap<string, number>;
    /** What stands over the map. No name is written under it. */
    covered?: readonly Box[];
  },
): Map<string, Label> {
  const { scale } = camera;
  const left = view.width / 2 - camera.x * scale;
  const top = view.height / 2 - camera.y * scale;

  context.save();
  context.setTransform(ratio * scale, 0, 0, ratio * scale, ratio * left, ratio * top);
  context.lineWidth = 1 / scale;
  for (const { level, path } of model.land) {
    context.globalAlpha = 0.42;
    context.fillStyle = ink.raised;
    context.fill(path, 'evenodd');
    context.globalAlpha = 0.3 + (level / TOP_LEVEL) * 0.45;
    context.strokeStyle = ink.strong;
    context.stroke(path);
  }
  const lines = (list: readonly number[], color: string, alpha: number, bend: number) => {
    context.beginPath();
    for (let i = 0; i < list.length; i += 4) {
      const x1 = list[i]!;
      const y1 = list[i + 1]!;
      const x2 = list[i + 2]!;
      const y2 = list[i + 3]!;
      context.moveTo(x1, y1);
      if (bend) {
        context.quadraticCurveTo(
          (x1 + x2) / 2 + (y2 - y1) * bend,
          (y1 + y2) / 2 - (x2 - x1) * bend,
          x2,
          y2,
        );
      } else context.lineTo(x2, y2);
    }
    context.globalAlpha = alpha;
    context.strokeStyle = color;
    context.stroke();
  };
  // Far links are a haze from afar and lines from nearby.
  lines(model.across, ink.strong, (quiet ? 0.5 : 1) * Math.min(0.4, 0.1 + scale * 0.14), 0.12);
  lines(model.inside, ink.strong, quiet ? 0.2 : 0.42, 0);
  context.restore();

  // Marks and names keep their size in pixels, so they are drawn without the map's scale.
  const seen: { node: MapNode; x: number; y: number; half: number }[] = [];
  for (const node of model.nodes) {
    const x = node.x * scale + left;
    const y = node.y * scale + top;
    if (x < -20 || y < -20 || x > view.width + 20 || y > view.height + 20) continue;
    seen.push({ node, x, y, half: halfOf(node, scale) });
  }
  const paint = (pick: (node: MapNode) => boolean, fill: string | null, stroke: string | null) => {
    context.beginPath();
    for (const { node, x, y, half } of seen) if (pick(node)) addMark(context, node, x, y, half);
    if (fill) {
      context.fillStyle = fill;
      context.fill();
    }
    if (stroke) {
      context.strokeStyle = stroke;
      context.lineWidth = 1;
      context.stroke();
    }
  };
  // Full is checked, hollow is not: the state reads without its colour.
  context.globalAlpha = quiet ? 0.4 : 1;
  paint((node) => node.shape === 'note' && node.state === 'checked', ink.second, null);
  paint((node) => node.shape === 'decision' && node.state === 'checked', ink.ink, null);
  paint((node) => node.shape === 'loose' && node.state === 'checked', null, ink.second);
  paint((node) => node.state === 'undated', null, ink.low);
  paint((node) => node.state === 'stale', ink.panel, ink.amber);
  context.globalAlpha = 1;

  // Names: topics first, then the notes with the most links, as long as there is room.
  const boxes: Box[] = [];
  const names = new Map<string, Label>();
  context.textBaseline = 'middle';
  const least = scale > 3.2 ? 0 : scale > 1.9 ? 2 : 5;
  const named = seen
    .filter(
      ({ node }) => node.topic || node.size >= least || (node.shape === 'decision' && scale > 1.1),
    )
    .sort(
      (a, b) => b.node.labelRank - a.node.labelRank || a.node.note.id.localeCompare(b.node.note.id),
    );
  const heads = seen
    .filter(({ node }) => node.topic)
    .map(({ node, x, y, half }) => ({
      node,
      box: { x: x - half - 8, y: y - half - 4, w: half * 2 + 16, h: half * 2 + 8 },
    }));
  let written = 0;
  for (const { node, x, y, half } of named) {
    if (written > 160) break;
    const total = node.topic ? topicCounts.get(node.note.topic ?? '') : undefined;
    const text = node.topic ? (node.note.topic ?? nameOf(node.note)) : nameOf(node.note);
    const count = total === undefined ? undefined : ` ${total}`;
    context.font = fontOf(node.topic, font);
    // A name keeps away from the marks of other topics, or it would look like theirs.
    const others = heads.filter((head) => head.node !== node).map((head) => head.box);
    const room = context.measureText(text + (count ?? '')).width + 8;
    const box = findRoom([...covered, ...others, ...boxes], x, y, half, room, view);
    if (!box) continue;
    const label: Label = { box, text, count, topic: node.topic };
    boxes.push(box);
    names.set(node.note.id, label);
    written += 1;
    writeLabel(context, ink, font, label, node.topic ? ink.ink : ink.second);
  }
  return names;
}

export interface Focus {
  chosen: string | null;
  hover: string | null;
  hits: ReadonlySet<string> | null;
  trail: readonly string[];
  accent: string;
}

/** What the owner does: the answer, the way here, the open note with its links, and the note under the pointer. */
export function drawFocus(
  context: Context,
  ink: Ink,
  font: string,
  index: VaultIndex,
  model: MapModel,
  camera: Camera,
  view: View,
  names: ReadonlyMap<string, Label>,
  { chosen, hover, hits, trail, accent }: Focus,
) {
  const place = (id: string) => {
    const node = model.byId.get(id);
    return node
      ? { node, ...toScreen(camera, view, node), half: halfOf(node, camera.scale) }
      : null;
  };
  const inView = ({ x, y }: Place) => x > -8 && y > -8 && x < view.width + 8 && y < view.height + 8;
  context.textBaseline = 'middle';
  context.lineWidth = 1;

  if (hits) {
    context.beginPath();
    for (const id of hits) {
      const at = place(id);
      if (!at || !inView(at)) continue;
      const half = Math.max(2, at.half + 0.6);
      context.rect(at.x - half, at.y - half, half * 2, half * 2);
    }
    context.fillStyle = ink.ink;
    context.fill();
    // The marks must not cover a name, so the names they touch are written again on top.
    for (const label of names.values()) {
      const { box } = label;
      for (const id of hits) {
        const at = place(id);
        if (!at || !clash(box, { x: at.x - 3, y: at.y - 3, w: 6, h: 6 })) continue;
        writeLabel(context, ink, font, label, label.topic ? ink.ink : ink.second);
        break;
      }
    }
  }

  // A line may pass under a name, never over it: the names it runs through are written again.
  const onMap = new Map<string, { label: Label; color: string }>();
  for (const [id, label] of names)
    onMap.set(id, { label, color: label.topic ? ink.ink : ink.second });
  const uncover = (lines: readonly (readonly [Place, Place])[]) => {
    for (const { label, color } of onMap.values())
      if (lines.some(([a, b]) => crosses(label.box, a, b)))
        writeLabel(context, ink, font, label, color);
  };

  // The way here: a dashed line from note to note, with the number of each step.
  const steps = trail.flatMap((id) => place(id) ?? []);
  if (steps.length > 1) {
    context.beginPath();
    steps.forEach(({ x, y }, i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.setLineDash([6, 4]);
    context.strokeStyle = ink.ink;
    context.globalAlpha = 0.75;
    context.stroke();
    context.setLineDash([]);
    context.globalAlpha = 1;
    uncover(steps.slice(1).map((step, i) => [steps[i]!, step]));
  }

  const boxes: Box[] = [...names.values()].map((label) => label.box);
  const label = (id: string, color: string, forced = false) => {
    const at = place(id);
    if (!at || !inView(at)) return;
    const old = names.get(id);
    if (old) {
      // The name is on the ground already: write it again in the brighter ink.
      writeLabel(context, ink, font, old, color);
      onMap.set(id, { label: old, color });
      return;
    }
    context.font = fontOf(false, font);
    const text = nameOf(at.node.note);
    const wide = context.measureText(text).width + 8;
    const box =
      findRoom(boxes, at.x, at.y, Math.max(at.half, 4), wide, view) ??
      (forced
        ? {
            // Beside the brackets of the open note, on the side that has room.
            x: at.x + 14 + wide > view.width - 4 ? at.x - 14 - wide : at.x + 14,
            y: at.y - LINE / 2,
            w: wide,
            h: LINE,
          }
        : null);
    if (!box) return;
    boxes.push(box);
    const fresh: Label = { box, text, topic: false };
    onMap.set(id, { label: fresh, color });
    writeLabel(context, ink, font, fresh, color);
  };

  const links = (id: string, color: string, alpha: number) => {
    const from = place(id);
    if (!from) return;
    context.beginPath();
    for (const other of index.near.get(id) ?? []) {
      const to = place(other);
      if (!to) continue;
      context.moveTo(from.x, from.y);
      context.lineTo(to.x, to.y);
    }
    context.strokeStyle = color;
    context.globalAlpha = alpha;
    context.stroke();
    context.globalAlpha = 1;
    uncover(
      [...(index.near.get(id) ?? [])].flatMap((other) => {
        const to = place(other);
        return to ? [[from, to] as const] : [];
      }),
    );
    // The marks come after the names, or a name would cut one.
    context.beginPath();
    for (const other of index.near.get(id) ?? []) {
      const to = place(other);
      if (to)
        addMark(context, { ...to.node, state: 'checked' }, to.x, to.y, Math.max(1.4, to.half));
    }
    context.fillStyle = color;
    context.fill();
  };

  if (chosen) {
    links(chosen, accent, 0.6);
    const at = place(chosen);
    if (at) {
      const half = Math.max(4, at.half + 1);
      const far = half + 6;
      boxes.push({ x: at.x - far, y: at.y - far, w: far * 2, h: far * 2 });
      const next = [...(index.near.get(chosen) ?? [])]
        .sort((a, b) => index.near.get(b)!.size - index.near.get(a)!.size)
        .slice(0, camera.scale > 1.4 ? 14 : 5);
      for (const id of next) label(id, ink.ink);
      label(chosen, accent, true);
      // The open note is the one bright thing on the map, so it comes last.
      context.save();
      if (ink.glow) {
        context.shadowColor = accent;
        context.shadowBlur = 14;
      }
      context.fillStyle = accent;
      context.fillRect(at.x - half, at.y - half, half * 2, half * 2);
      context.restore();
      context.beginPath();
      for (const [sx, sy] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        context.moveTo(at.x + sx * far, at.y + sy * (far - 5));
        context.lineTo(at.x + sx * far, at.y + sy * far);
        context.lineTo(at.x + sx * (far - 5), at.y + sy * far);
      }
      context.strokeStyle = accent;
      context.stroke();
    }
  }

  context.font = `500 ${TEXT}px ${font}`;
  steps.slice(0, -1).forEach(({ x, y }, i) => {
    const text = String(i + 1);
    const box = { x: x - 8, y: y - 8, w: 16, h: 16 };
    context.fillStyle = ink.panel;
    context.fillRect(box.x, box.y, box.w, box.h);
    context.strokeStyle = ink.ink;
    context.strokeRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1);
    context.fillStyle = ink.ink;
    context.fillText(text, x - context.measureText(text).width / 2, y + 0.5);
  });

  if (hover && hover !== chosen) {
    links(hover, ink.ink, 0.5);
    const at = place(hover);
    if (at) {
      const half = Math.max(5, at.half + 3);
      context.strokeStyle = ink.ink;
      context.strokeRect(at.x - half, at.y - half, half * 2, half * 2);
      label(hover, ink.ink, true);
    }
  }
}

/** The note nearest to a point, within `reach` pixels. */
export function nodeAt(
  model: MapModel,
  camera: Camera,
  view: View,
  at: Place,
  reach = 12,
): string | null {
  const world = toWorld(camera, view, at);
  let best: string | null = null;
  let least = (reach / camera.scale) ** 2;
  for (const node of model.nodes) {
    // A big mark is easier to hit than a small one beside it.
    const far =
      (node.x - world.x) ** 2 +
      (node.y - world.y) ** 2 -
      (halfOf(node, camera.scale) / camera.scale) ** 2;
    if (far < least) {
      least = far;
      best = node.note.id;
    }
  }
  return best;
}

/** The nearest note in the direction of an arrow key, with linked notes counted as closer. */
export function nodeTowards(
  index: VaultIndex,
  model: MapModel,
  from: string,
  dx: number,
  dy: number,
): string {
  const start = model.byId.get(from);
  if (!start) return from;
  const linked = index.near.get(from)!;
  let best = from;
  let least = Infinity;
  for (const node of model.nodes) {
    const x = node.x - start.x;
    const y = node.y - start.y;
    const along = x * dx + y * dy;
    const aside = Math.abs(x * dy) + Math.abs(y * dx);
    if (along <= 0 || aside > along * 1.2) continue;
    const cost = (along + aside * 1.6) * (linked.has(node.note.id) ? 0.35 : 1);
    if (cost < least) {
      least = cost;
      best = node.note.id;
    }
  }
  return best;
}
