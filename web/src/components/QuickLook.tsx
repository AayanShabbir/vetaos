import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { schoolCourseColor, type SchoolItemOrigin } from '../data/school';
import styles from './QuickLook.module.css';

export interface QuickLookItem {
  id: string;
  course: string;
  text: string;
  meta?: string;
  prompt?: string;
  /** Verified data-path provenance; imported snapshots arrive without it. */
  origin?: SchoolItemOrigin;
}

export interface QuickLookProps {
  item: QuickLookItem | null;
  dueDate?: Date | null;
  color?: string;
  /** Element focus returns to on close (the thumb). Falls back to the previously focused element. */
  origin?: HTMLElement | null;
  onClose: () => void;
}

const DEFAULT_PROMPTS: Record<string, string> = {
  'sch-1':
    'Review the reaction types and balance each equation. Calculate the required mole ratios and show your stoichiometry work. Check units and significant figures before submitting.',
  'sch-2':
    'Write the Methods and Introduction for Labs 1–2. Explain the purpose of each experiment and the underlying chemical principles. Describe the procedure in past tense, including materials and measurements. Cite sources and review the report for clarity.',
  'sch-3':
    'Review the Lab 03 procedure and identify key safety precautions. Study periodic trends and the assigned video before answering each quiz question. Check your responses before submitting.',
  'sch-4':
    'Prepare a study sheet for Exam 1 covering kinematics and vectors. Include the principal equations, variable definitions and units. Work through a displacement problem and a vector-components example.',
  'sch-5':
    'Complete the energy problems in WebAssign HW07–08. Draw a diagram for each situation and identify the system. Apply conservation of energy, show calculations and check units.',
  'sch-6':
    'Review antiderivatives and the fundamental theorem of calculus. Sketch a function and interpret the area under its curve. Practice substitution and check each result by differentiation.',
  'sch-7':
    'Read the assigned texts on technology, ethics and policy. Summarize the central argument and identify its supporting evidence. Choose a short quotation and explain one question for seminar discussion.',
};

export type QuickLookArtworkKind =
  | 'lab'
  | 'quiz'
  | 'exam'
  | 'homework'
  | 'reading'
  | 'calculus'
  | 'paragraph';

export function classifyQuickLookItem(item: Pick<QuickLookItem, 'text' | 'meta'>): QuickLookArtworkKind {
  const t = `${item.text ?? ''} ${item.meta ?? ''}`.toLowerCase();
  if (/lab report|lab writeup/.test(t)) return 'lab';
  if (/quiz|\bcq\d/.test(t)) return 'quiz';
  if (/study sheet|formula|exam prep/.test(t)) return 'exam';
  if (/webassign/.test(t)) return 'homework';
  if (/reading|brief/.test(t)) return 'reading';
  if (/calculus prep/.test(t)) return 'calculus';
  return 'paragraph';
}

export function getQuickLookPrompt(item: QuickLookItem): string {
  return (
    item.prompt ||
    (item.origin === 'fixture' ? DEFAULT_PROMPTS[item.id] : undefined) ||
    `Review the course material for ${item.text}. Identify the main concepts and work through the relevant examples. Show your reasoning and check your work before submitting.`
  );
}

export function QuickLookArtwork({
  item,
  color,
}: {
  item: Pick<QuickLookItem, 'course' | 'text' | 'meta'>;
  color?: string;
}) {
  const accent = color || schoolCourseColor(item.course);
  const kind = classifyQuickLookItem(item);

  return (
    <svg viewBox="0 0 56 72" aria-hidden="true" focusable="false">
      <rect x={0} y={0} width={56} height={72} fill="var(--hv-panel-elevated)" />
      <rect x={0} y={0} width={56} height={4} fill={accent} />
      <rect x={7} y={10} width={27} height={2} fill="var(--hv-text-secondary)" />
      <rect x={7} y={15} width={39} height={1} fill="var(--hv-text-tertiary)" />

      {kind === 'lab' && (
        <>
          <rect x={7} y={20} width={42} height={7} fill="var(--hv-card-border)" />
          {[30, 38, 46, 54, 62].map((y) => (
            <line key={`h-${y}`} x1={7} y1={y} x2={49} y2={y} stroke="var(--hv-card-border-hover)" strokeWidth="0.7" />
          ))}
          {[7, 21, 35, 49].map((x) => (
            <line key={`v-${x}`} x1={x} y1={30} x2={x} y2={62} stroke="var(--hv-card-border-hover)" strokeWidth="0.7" />
          ))}
        </>
      )}

      {kind === 'quiz' &&
        [0, 1, 2, 3].map((i) => {
          const y = 23 + i * 11;
          return (
            <g key={`q-${i}`}>
              <line x1={7} y1={y} x2={47} y2={y} stroke="var(--hv-card-border-hover)" strokeWidth="0.7" />
              {[0, 1, 2].map((j) => (
                <circle
                  key={`c-${i}-${j}`}
                  cx={10 + j * 9}
                  cy={y + 4}
                  r={1.3}
                  fill="none"
                  stroke="var(--hv-card-border-hover)"
                  strokeWidth="0.6"
                />
              ))}
            </g>
          );
        })}

      {kind === 'exam' &&
        [22, 34, 46, 58].map((y) =>
          [7, 29].map((x) => (
            <g key={`e-${x}-${y}`}>
              <rect x={x} y={y} width={19} height={9} fill="var(--hv-card-border)" />
              <line
                x1={x + 3}
                y1={y + 4}
                x2={x + 16}
                y2={y + 4}
                stroke="var(--hv-card-border-hover)"
                strokeWidth="0.7"
              />
            </g>
          )),
        )}

      {kind === 'homework' && (
        <>
          {[
            'M8 20v4',
            'M7 20h3v2H7v2h3',
            'M7 20h3v4H7 M8 22h2',
            'M7 20v2h3 M10 20v4',
          ].map((d, i) => (
            <g key={`hw-${i}`}>
              <path
                d={d}
                transform={`translate(0 ${i * 8})`}
                fill="none"
                stroke={accent}
                strokeWidth="0.65"
              />
              <line
                x1={12}
                y1={23 + i * 8}
                x2={29}
                y2={23 + i * 8}
                stroke="var(--hv-card-border-hover)"
                strokeWidth="0.7"
              />
            </g>
          ))}
          <rect x={34} y={27} width={14} height={20} fill="var(--hv-card-border)" />
          <line x1={36} y1={44} x2={46} y2={30} stroke="var(--hv-card-border-hover)" strokeWidth="0.7" />
        </>
      )}

      {kind === 'calculus' && (
        <>
          <line x1={10} y1={58} x2={48} y2={58} stroke="var(--hv-text-tertiary)" strokeWidth="0.7" />
          <line x1={14} y1={62} x2={14} y2={22} stroke="var(--hv-text-tertiary)" strokeWidth="0.7" />
          <path
            d="M16 54 C24 54 24 43 30 42 S40 32 47 24"
            fill="none"
            stroke={accent}
            strokeWidth="1.5"
          />
        </>
      )}

      {(kind === 'reading' || kind === 'paragraph') && (
        <>
          {[22, 27, 32, 37, 42, 47, 52].map((y) => (
            <line
              key={`p-${y}`}
              x1={7}
              y1={y}
              x2={y === 52 ? 35 : 48}
              y2={y}
              stroke="var(--hv-card-border-hover)"
              strokeWidth="0.7"
            />
          ))}
          {kind === 'reading' && <rect x={7} y={59} width={30} height={3} fill={accent} />}
        </>
      )}
    </svg>
  );
}

export function QuickLookThumb({
  item,
  color,
  onOpen,
}: {
  item: QuickLookItem;
  color?: string;
  onOpen: (item: QuickLookItem, origin: HTMLButtonElement) => void;
}) {
  return (
    <button
      type="button"
      className={`${styles.thumb} school-ql-thumb`}
      data-ql-id={item.id}
      data-testid={`school-ql-thumb-${item.id}`}
      aria-label={`Preview ${item.text}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen(item, e.currentTarget);
      }}
    >
      <QuickLookArtwork item={item} color={color} />
    </button>
  );
}

export function QuickLook({ item, dueDate, color, origin, onClose }: QuickLookProps) {
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previousRef = useRef<HTMLElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [closing, setClosing] = useState(false);

  const triggerClose = () => {
    if (closeTimerRef.current !== null) return;
    // Focus restore is synchronous (legacy close(), r18-school-quicklook.js:41); only DOM removal waits.
    const target = origin ?? previousRef.current;
    if (target && target.isConnected) target.focus();
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      onClose();
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setClosing(false);
      onClose();
    }, 160);
  };

  // Listener is torn down as soon as closing starts, not after the 160 ms timer.
  useEffect(() => {
    if (!item || closing) return;
    previousRef.current = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        triggerClose();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        closeRef.current?.focus();
      }
    };

    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item, closing]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current);
    };
  }, []);

  if (!item) return null;

  return createPortal(
    <div
      className={[styles.scrim, 'school-ql-scrim', closing ? `${styles.isClosing} is-closing` : '']
        .filter(Boolean)
        .join(' ')}
      onClick={(e) => {
        if (e.target === e.currentTarget) triggerClose();
      }}
    >
      <section
        className={`${styles.card} school-ql-card`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="school-ql-title"
      >
        <header className={`${styles.header} school-ql-header`}>
          <span className={`${styles.chip} school-ql-chip`}>
            {item.course || 'School'}
          </span>
          <h2 id="school-ql-title" className={styles.title}>
            {item.text}
          </h2>
          <div className={`${styles.date} school-ql-date`}>
            {dueDate
              ? `Due ${dueDate.toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}`
              : 'No due date'}
          </div>
          <button
            ref={closeRef}
            type="button"
            className={`${styles.close} school-ql-close`}
            data-testid="school-ql-close"
            aria-label="Close preview"
            onClick={triggerClose}
          >
            <span aria-hidden="true">×</span>
            <kbd className={styles.key} aria-hidden="true">
              Esc
            </kbd>
          </button>
        </header>
        <div className={`${styles.preview} school-ql-preview`}>
          <QuickLookArtwork item={item} color={color} />
        </div>
        <p className={`${styles.prompt} school-ql-prompt`}>{getQuickLookPrompt(item)}</p>
      </section>
    </div>,
    document.body,
  );
}
