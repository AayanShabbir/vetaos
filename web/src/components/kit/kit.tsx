import {
  createContext,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { ActionButton } from '../../actions/ActionButton';
import { registerActions, type NamedAction } from '../../actions/namedActions';
import styles from './kit.module.css';

const cx = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');

export type Tone = 'ok' | 'wait' | 'fail' | 'idle';
/** A chip can also say that something runs right now. */
export type ChipTone = Tone | 'run';

const TONE_GLYPH: Record<ChipTone, string> = { ok: '●', run: '►', wait: '◆', fail: '▲', idle: '○' };
const TONE_CLASS: Record<ChipTone, string | undefined> = {
  ok: styles.ok,
  run: styles.run,
  wait: styles.wait,
  fail: styles.fail,
  idle: '',
};

export type ButtonProps = ComponentProps<'button'> & {
  variant?: 'outline' | 'chosen' | 'quiet' | 'danger';
  /** Square 28px button; give it an aria-label. */
  icon?: boolean;
  action?: NamedAction;
  arg?: string;
};

export function Btn({ variant = 'outline', icon, action, arg, className, ...rest }: ButtonProps) {
  const classes = cx(
    styles.btn,
    styles.cutControl,
    variant !== 'outline' && styles[variant],
    icon && styles.icon,
    className,
  );
  // ActionButton sets its own onClick after the spread, so the named action always wins.
  if (action) return <ActionButton {...rest} className={classes} action={action} arg={arg} />;
  return <button type="button" {...rest} className={classes} />;
}

/** The key that already does what the button does. Hidden from the button's accessible name. */
function KeyHint({ children }: { children: string }) {
  return (
    <kbd className={styles.key} aria-hidden="true">
      {children}
    </kbd>
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  id?: string;
  testId?: string;
  attrs?: Record<`data-${string}`, string>;
}

/**
 * Joined buttons. `value` is one choice, or a set for on/off filters.
 * kind="tab" is for switching views (arrows move), kind="press" for filters.
 */
export function Segments<T extends string>({
  label,
  ariaLabel,
  options,
  value,
  onSelect,
  kind = 'press',
}: {
  label?: string;
  ariaLabel: string;
  options: readonly SegmentOption<T>[];
  value: T | ReadonlySet<string>;
  onSelect: (value: T) => void;
  kind?: 'press' | 'tab';
}) {
  const isOn = (v: T) => (typeof value === 'string' ? value === v : value.has(v));
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const buttons = [...event.currentTarget.parentElement!.querySelectorAll('button')];
    const next = buttons[(buttons.indexOf(event.currentTarget) + step + buttons.length) % buttons.length];
    next?.focus();
    if (kind === 'tab') next?.click();
  };
  return (
    <div className={styles.segmentLine}>
      {label ? <span className={styles.segmentLabel}>{label}</span> : null}
      <div
        className={cx(styles.segments, styles.cutControl)}
        role={kind === 'tab' ? 'tablist' : 'group'}
        aria-label={ariaLabel}
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={cx(styles.segment, isOn(option.value) && styles.segmentOn)}
            id={option.id}
            data-testid={option.testId}
            {...option.attrs}
            {...(kind === 'tab'
              ? { role: 'tab' as const, 'aria-selected': isOn(option.value) }
              : { 'aria-pressed': isOn(option.value) })}
            onClick={() => onSelect(option.value)}
            onKeyDown={onKeyDown}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function SearchField({
  label,
  ref,
  ...rest
}: ComponentProps<'input'> & { label: string }) {
  return (
    <label className={styles.search}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="7" cy="7" r="4.5" />
        <path d="m10.5 10.5 3.5 3.5" />
      </svg>
      <span className="sr-only">{label}</span>
      <input ref={ref} type="search" autoComplete="off" {...rest} />
    </label>
  );
}

export function Panel({
  title,
  meta,
  actions,
  children,
  className,
  bodyClassName,
  ...rest
}: Omit<ComponentProps<'section'>, 'title'> & {
  title?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  bodyClassName?: string;
}) {
  return (
    <section {...rest} className={cx(styles.panel, styles.cutPanel, className)}>
      {title || actions ? (
        <header className={styles.panelHead}>
          <div className={styles.panelNames}>
            {title ? <h2 className={styles.panelTitle}>{title}</h2> : null}
            {meta ? <p className={styles.meta}>{meta}</p> : null}
          </div>
          {actions}
        </header>
      ) : null}
      <div className={cx(styles.panelBody, bodyClassName)}>{children}</div>
    </section>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className={styles.sectionTitle}>{children}</h3>;
}

export function Meta({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx(styles.meta, className)}>{children}</span>;
}

/** A list row: title, optional trailing chip, optional second line. */
export function Row({
  title,
  meta,
  trailing,
  selected,
  className,
  ...rest
}: Omit<ComponentProps<'button'>, 'title'> & {
  title: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  selected?: boolean;
}) {
  return (
    <button type="button" {...rest} className={cx(styles.row, selected && styles.rowOn, className)}>
      <span className={styles.rowTitle}>{title}</span>
      <span>{trailing}</span>
      {meta ? <span className={styles.rowMeta}>{meta}</span> : null}
    </button>
  );
}

export function RowList({ children, ...rest }: ComponentProps<'ul'>) {
  return (
    <ul {...rest} className={styles.rows}>
      {children}
    </ul>
  );
}

export interface Column<T> {
  key: string;
  label: string;
  width?: string;
  render: (row: T) => ReactNode;
}

const NUMBER = /^[+\-−$]?\d[\d.,]*\s?(%|[a-z]{1,3}|\/\s?\d[\d.,]*)?$/i;
const NO_VALUE = /^(—|–|-|)$/;

/** Plain numbers line up on the right. Anything drawn as an element keeps its own layout. */
function isNumericColumn(cells: readonly ReactNode[]): boolean {
  let numbers = 0;
  for (const cell of cells) {
    if (typeof cell !== 'number' && typeof cell !== 'string') return false;
    const text = String(cell).trim();
    if (NUMBER.test(text)) numbers += 1;
    else if (!NO_VALUE.test(text)) return false;
  }
  return numbers > 0;
}

export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  selectedKey,
  onSelect,
  rowProps,
}: {
  label: string;
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  selectedKey?: string | null;
  onSelect?: (key: string) => void;
  rowProps?: (row: T) => Record<`data-${string}`, string>;
}) {
  const cells = rows.map((row) => columns.map((column) => column.render(row)));
  const numeric = columns.map((_, index) => isNumericColumn(cells.map((row) => row[index])));
  return (
    <table className={styles.table} aria-label={label}>
      <thead>
        <tr>
          {columns.map((column, index) => (
            <th
              key={column.key}
              scope="col"
              data-numeric={numeric[index] ? '' : undefined}
              style={column.width ? { width: column.width } : undefined}
            >
              {column.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, rowIndex) => {
          const key = rowKey(row);
          return (
            <tr
              key={key}
              {...rowProps?.(row)}
              data-clickable={onSelect ? '' : undefined}
              aria-selected={onSelect ? key === selectedKey : undefined}
              onClick={onSelect ? () => onSelect(key) : undefined}
            >
              {columns.map((column, index) => (
                <td key={column.key} data-numeric={numeric[index] ? '' : undefined}>
                  {index === 0 && onSelect ? (
                    <button type="button" className={styles.cellButton}>
                      {cells[rowIndex]![index]}
                    </button>
                  ) : (
                    cells[rowIndex]![index]
                  )}
                </td>
              ))}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function StateChip({
  tone = 'idle',
  boxed,
  children,
  ...rest
}: ComponentProps<'span'> & { tone?: ChipTone; boxed?: boolean }) {
  return (
    <span {...rest} className={cx(styles.chip, TONE_CLASS[tone], boxed && styles.tag)}>
      <span aria-hidden="true">{TONE_GLYPH[tone]}</span>
      {children}
    </span>
  );
}

export function KeyValue({ rows }: { rows: ReadonlyArray<readonly [ReactNode, ReactNode]> }) {
  return (
    <dl className={styles.kv}>
      {rows.map(([key, val], index) => (
        <div key={index} style={{ display: 'contents' }}>
          <dt>{key}</dt>
          <dd>{val}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Meter({ label, value }: { label: string; value: number }) {
  const pct = Math.max(0, Math.min(100, value));
  return (
    <div
      className={styles.meter}
      role="meter"
      aria-label={label}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <span style={{ width: `${pct}%` }} />
    </div>
  );
}

export function Count({ children }: { children: ReactNode }) {
  return <span className={styles.count}>{children}</span>;
}

/** The one task card, matching the cards on the Pipelines graph. */
export function TaskCard({
  who,
  title,
  state,
  tone,
  trailing,
  selected,
  className,
  ...rest
}: Omit<ComponentProps<'button'>, 'title'> & {
  who: ReactNode;
  title: ReactNode;
  state: ReactNode;
  tone?: ChipTone;
  trailing?: ReactNode;
  selected?: boolean;
}) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(styles.taskCard, styles.cutControl, selected && styles.taskCardOn, className)}
    >
      <Meta>{who}</Meta>
      <span className={styles.taskTitle}>{title}</span>
      <span className={styles.taskFoot}>
        <StateChip tone={tone} boxed>
          {state}
        </StateChip>
        <Meta>{trailing}</Meta>
      </span>
    </button>
  );
}

/** Empty, error and loading states. */
export function Empty({
  title,
  children,
  error,
  loading,
  ...rest
}: Omit<ComponentProps<'div'>, 'title'> & { title: string; error?: boolean; loading?: boolean }) {
  return (
    <div {...rest} className={styles.empty} role={error ? 'alert' : undefined} aria-busy={loading || undefined}>
      <StateChip tone={error ? 'fail' : 'idle'}>{title}</StateChip>
      {loading ? <div className={styles.skeleton} style={{ width: '70%' }} /> : null}
      {children}
    </div>
  );
}

export interface DiagnosticSource {
  id: string;
  name: string;
  tone: Tone;
  state: ReactNode;
  detail?: ReactNode;
  reread?: () => void;
  testId?: string;
  dataState?: string;
}

/** What a frame adds to every page heading inside it. */
export interface HeadingFrame {
  icon: ReactNode;
  /** Stands before the page's own buttons. */
  hint: ReactNode;
  /** The last line of Diagnostics. */
  source: DiagnosticSource;
}
export const HeadingParts = createContext<HeadingFrame | null>(null);

/** Tab heading: name, one line of facts, Diagnostics beside them, the tab's buttons at the far right. */
export function PageHeading({
  title,
  icon,
  facts,
  sources: own,
  actions,
}: {
  title: string;
  icon?: ReactNode;
  facts?: ReactNode;
  sources: readonly DiagnosticSource[];
  actions?: ReactNode;
}) {
  const frame = useContext(HeadingParts);
  const sources = frame ? [...own, frame.source] : own;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const rereads = useRef(new Map<string, () => void>());
  const id = useId();
  const faults = sources.filter((source) => source.tone === 'fail').length;
  const tone: Tone = faults ? 'fail' : sources.some((s) => s.tone === 'wait') ? 'wait' : 'ok';
  const word = faults ? `${faults} fault${faults === 1 ? '' : 's'}` : tone === 'wait' ? 'check' : 'ok';

  // Diagnostics is a named action too, so it can be pressed by name like every button.
  const named = useMemo(() => {
    const toggle: NamedAction = {
      name: 'page.diagnostics',
      label: () => 'Open or close Diagnostics',
      outside: false,
      run: () => setOpen((v) => !v),
    };
    const close: NamedAction = {
      name: 'page.diagnosticsClose',
      label: () => 'Close Diagnostics',
      outside: false,
      run: () => {
        setOpen(false);
        trigger.current?.focus();
      },
    };
    const reread: NamedAction = {
      name: 'page.reread',
      label: (sourceId) => `Read ${sourceId} again`,
      outside: false,
      run: (sourceId) => rereads.current.get(sourceId)?.(),
    };
    return { toggle, close, reread };
  }, []);

  useEffect(() => {
    rereads.current = new Map(sources.flatMap((s) => (s.reread ? [[s.id, s.reread]] : [])));
  });

  useEffect(() => registerActions(Object.values(named)), [named]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open]);

  return (
    <header className={cx(styles.heading, styles.cutControl)} data-testid="page-heading">
      <h1 className={styles.headingTitle}>
        {icon ?? frame?.icon}
        {title}
      </h1>
      {facts ? <Meta className={styles.headingFacts}>{facts}</Meta> : null}
      <ActionButton
        ref={trigger}
        className={cx(styles.btn, styles.cutControl)}
        aria-expanded={open}
        aria-controls={id}
        data-testid="diagnostics-button"
        action={named.toggle}
      >
        <span className={cx(styles.dot, TONE_CLASS[tone])} aria-hidden="true" />
        Diagnostics · {word}
      </ActionButton>
      <div className={styles.headingActions}>
        {frame?.hint}
        {actions}
      </div>
      <Panel
        id={id}
        className={styles.drawer}
        hidden={!open}
        aria-label={`${title} diagnostics`}
        title="Diagnostics"
        meta={`What ${title} reads`}
        actions={
          <Btn variant="quiet" action={named.close}>
            Close <KeyHint>Esc</KeyHint>
          </Btn>
        }
      >
        {sources.map((source) => (
          <div key={source.id} className={styles.source}>
            <div className={styles.sourceHead}>
              <strong>{source.name}</strong>
              <StateChip tone={source.tone} data-testid={source.testId} data-ledger-state={source.dataState}>
                {source.state}
              </StateChip>
            </div>
            {source.detail ? <Meta>{source.detail}</Meta> : null}
            {source.reread ? (
              <Btn action={named.reread} arg={source.id} aria-label={`Read ${source.name} again`}>
                Read again
              </Btn>
            ) : null}
          </div>
        ))}
      </Panel>
    </header>
  );
}

/** The harness ink class: give any element `{...hueProps('codex')}` and use `var(--hue)`. */
export const hueProps = (harness: string) => ({ className: styles.hue!, 'data-harness': harness.toLowerCase() });

/** Details at the right edge. Escape or Close puts them away. */
export function SlideIn({
  open,
  onClose,
  harness,
  children,
  className,
  ...rest
}: Omit<ComponentProps<typeof Panel>, 'actions' | 'hidden'> & {
  open: boolean;
  onClose: () => void;
  harness?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <Panel
      {...rest}
      hidden={!open}
      data-harness={harness?.toLowerCase()}
      className={cx(styles.slide, styles.hue, className)}
      actions={
        <Btn variant="quiet" onClick={onClose}>
          Close <KeyHint>Esc</KeyHint>
        </Btn>
      }
    >
      {children}
    </Panel>
  );
}

export interface GateStep {
  label: ReactNode;
  time?: ReactNode;
  detail?: ReactNode;
  state: 'done' | 'now' | 'next' | 'fail';
}

const STEP_CLASS = { done: styles.stepDone, now: styles.stepNow, next: styles.stepNext, fail: styles.stepFail };
const STEP_WORD = { done: 'done', now: 'in progress', next: 'not started', fail: 'failed' };

export function GateLadder({ label, steps }: { label: string; steps: readonly GateStep[] }) {
  return (
    <ol className={styles.ladder} aria-label={label}>
      {steps.map((step, index) => (
        <li key={index} className={cx(styles.step, STEP_CLASS[step.state])} data-state={step.state}>
          <span>
            {step.label}
            <span className="sr-only"> · {STEP_WORD[step.state]}</span>
          </span>
          <Meta>{step.time}</Meta>
          {step.detail ? <Meta className={styles.stepDetail}>{step.detail}</Meta> : null}
        </li>
      ))}
    </ol>
  );
}
