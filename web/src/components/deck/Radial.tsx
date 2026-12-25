import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Btn, Meta } from '../kit/kit';
import styles from './Radial.module.css';

export interface RadialItem {
  /** The name of the action, for `pressAction`. */
  name: string;
  label: string;
  /** Why it cannot run now. It stays in the wheel and says so. */
  blocked?: string | null;
}

const MOST = 8;
const INNER = 40;
const OUTER = 68;
const LABEL_AT = 84;
const LABEL_WIDTH = 128;
const WIDE = 2 * (LABEL_AT + LABEL_WIDTH);
const EDGE = 8;

const turn = (index: number, count: number) => (index / count) * 2 * Math.PI - Math.PI / 2;
const at = (angle: number, radius: number) =>
  `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`;

function sector(index: number, count: number): string {
  if (count === 1) {
    return `M0 ${-OUTER}A${OUTER} ${OUTER} 0 1 1 -0.01 ${-OUTER}M0 ${-INNER}A${INNER} ${INNER} 0 1 0 0.01 ${-INNER}`;
  }
  const half = Math.PI / count;
  // The same open strip on both arcs, so that the gaps between sectors have straight sides.
  const outer = half - 2 / OUTER;
  const inner = half - 2 / INNER;
  const middle = turn(index, count);
  const large = count === 2 && outer * 2 > Math.PI ? 1 : 0;
  return [
    `M${at(middle - outer, OUTER)}`,
    `A${OUTER} ${OUTER} 0 ${large} 1 ${at(middle + outer, OUTER)}`,
    `L${at(middle + inner, INNER)}`,
    `A${INNER} ${INNER} 0 ${large} 0 ${at(middle - inner, INNER)}Z`,
  ].join('');
}

/** Keeps `before` and `after` free around the value. Without that room it stands in the middle. */
function clamp(value: number, room: number, before: number, after: number): number {
  return room < before + after ? room / 2 : Math.min(room - after, Math.max(before, value));
}

/**
 * Actions around a point. Keys 1 to 8 press them, the arrows go around, Escape closes. The wheel holds
 * at most eight; more than that belongs in a list.
 */
export function Radial({
  at: center,
  items,
  label,
  onPick,
  onClose,
  within = 'window',
  autoFocus = true,
}: {
  at: { x: number; y: number };
  items: readonly RadialItem[];
  label: string;
  onPick: (name: string) => void;
  onClose: () => void;
  /** `window`: over the whole page, at a point of the window. `parent`: inside the positioned parent. */
  within?: 'window' | 'parent';
  autoFocus?: boolean;
}) {
  const shown = items.slice(0, MOST);
  const count = shown.length;
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const [room, setRoom] = useState({ width: window.innerWidth, height: window.innerHeight });
  const current = active === null ? null : (shown[active] ?? null);

  useEffect(() => {
    const parent = within === 'parent' ? root.current?.parentElement : null;
    const read = () =>
      setRoom(
        parent
          ? { width: parent.clientWidth, height: parent.clientHeight }
          : { width: window.innerWidth, height: window.innerHeight },
      );
    read();
    window.addEventListener('resize', read);
    const observer =
      parent && typeof ResizeObserver === 'function' ? new ResizeObserver(read) : null;
    if (parent) observer?.observe(parent);
    return () => {
      window.removeEventListener('resize', read);
      observer?.disconnect();
    };
  }, [within]);

  // Focus comes in when the wheel opens and goes back where it was when the wheel closes.
  useEffect(() => {
    if (!autoFocus) return;
    const before = document.activeElement;
    const wheel = root.current;
    wheel?.querySelector<HTMLElement>('[role="menuitem"]')?.focus({ preventScroll: true });
    return () => {
      const held = document.activeElement;
      if (before instanceof HTMLElement && (held === document.body || wheel?.contains(held))) {
        before.focus({ preventScroll: true });
      }
    };
  }, [autoFocus]);

  useEffect(() => {
    const outside = (event: globalThis.PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [onClose]);

  const focus = (index: number) => {
    setActive(index);
    root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]')[index]?.focus();
  };
  const press = (index: number) => {
    const item = shown[index];
    if (!item) return;
    if (item.blocked) focus(index);
    else onPick(item.name);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const from = active ?? 0;
    if (event.key === 'Escape') onClose();
    else if (/^[1-8]$/.test(event.key)) press(Number(event.key) - 1);
    else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') focus((from + 1) % count);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
      focus((from - 1 + count) % count);
    else if (event.key === 'Home') focus(0);
    else if (event.key === 'End') focus(count - 1);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const compact = room.width < WIDE + 4 * EDGE;
  // Room around the point. The line of words under the wheel makes the lower part taller.
  const side = compact ? OUTER + 4 : WIDE / 2 + EDGE;
  const up = compact ? OUTER + 4 : LABEL_AT + 32;
  const down = up + (compact ? 60 : 32);
  const margin = within === 'window' ? EDGE : 0;
  const x = clamp(center.x, room.width, side + margin, side + margin);
  const y = clamp(center.y, room.height, up + margin, down + margin);
  const caption = [
    current?.blocked
      ? `${current.label}: blocked, ${current.blocked}`
      : compact
        ? current?.label
        : null,
    items.length > MOST ? `${MOST} of ${items.length} actions shown` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const wheel = (
    <div
      ref={root}
      className={styles.radial}
      role="menu"
      aria-label={label}
      data-within={within}
      data-compact={compact || undefined}
      style={{ left: Math.round(x), top: Math.round(y) }}
      onKeyDown={onKeyDown}
      onPointerLeave={() => {
        if (!root.current?.contains(document.activeElement)) setActive(null);
      }}
    >
      {within === 'window' ? (
        <span
          className={styles.ground}
          style={{ left: -side, top: -up, width: 2 * side, height: up + down }}
        />
      ) : null}
      <svg
        className={styles.wheel}
        viewBox="-72 -72 144 144"
        width="144"
        height="144"
        aria-hidden="true"
      >
        <circle className={styles.hub} r={INNER - 6} />
        <path className={styles.cross} d="M-6 0h12M0 -6v12" />
        {shown.map((item, index) => {
          const angle = turn(index, count);
          const middle = (INNER + OUTER) / 2;
          return (
            <g
              key={item.name}
              className={styles.sector}
              data-on={active === index || undefined}
              data-blocked={item.blocked ? '' : undefined}
              onPointerEnter={() => setActive(index)}
              onClick={() => press(index)}
            >
              <path d={sector(index, count)} />
              {compact ? null : (
                <path className={styles.lead} d={`M${at(angle, OUTER)}L${at(angle, 72)}`} />
              )}
              <text x={middle * Math.cos(angle)} y={middle * Math.sin(angle)} dy="0.35em">
                {index + 1}
              </text>
            </g>
          );
        })}
      </svg>
      {shown.map((item, index) => {
        const angle = turn(index, count);
        const cos = Math.cos(angle);
        const place = Math.abs(cos) < 0.3 ? 'middle' : cos > 0 ? 'right' : 'left';
        const radius = compact ? (INNER + OUTER) / 2 : LABEL_AT;
        return (
          <span
            key={item.name}
            className={styles.item}
            data-side={compact ? 'middle' : place}
            style={{ left: Math.round(radius * cos), top: Math.round(radius * Math.sin(angle)) }}
          >
            <Btn
              role="menuitem"
              variant="quiet"
              className={styles.label}
              tabIndex={index === (active ?? 0) ? 0 : -1}
              aria-label={item.label}
              aria-disabled={item.blocked ? true : undefined}
              aria-description={item.blocked ? `Blocked: ${item.blocked}` : undefined}
              aria-keyshortcuts={String(index + 1)}
              data-on={active === index || undefined}
              onFocus={() => setActive(index)}
              onPointerEnter={() => setActive(index)}
              onClick={() => press(index)}
            >
              <span className={styles.words}>{compact ? '' : item.label}</span>
              {item.blocked && !compact ? <span aria-hidden="true">⊘</span> : null}
            </Btn>
          </span>
        );
      })}
      <span
        className={styles.caption}
        style={{ top: compact ? OUTER + 8 : LABEL_AT + 32 }}
        aria-hidden="true"
      >
        {caption ? <Meta>{caption}</Meta> : null}
      </span>
    </div>
  );
  return within === 'window' ? createPortal(wheel, document.body) : wheel;
}
