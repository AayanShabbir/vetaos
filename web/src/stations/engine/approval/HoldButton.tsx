import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from 'react';
import { pressAction, type NamedAction } from '../../../actions/namedActions';
import { Btn } from '../../../components/kit/kit';
import styles from './HoldButton.module.css';

export const HOLD_MS = 800;

/**
 * A button that has to be kept pressed. A short press, or a press by name, only runs `action`, which
 * asks for the hold. `onHeld` runs once, after the full time, and only when nothing blocked it meanwhile.
 */
export function HoldButton({
  action,
  arg,
  onHeld,
  children,
  ...rest
}: {
  action: NamedAction;
  arg: string;
  onHeld: () => void;
  children: ReactNode;
  className?: string;
  /** Red for a stop, plain for a stop with nothing to stop. Ice without it. */
  variant?: 'danger' | 'outline';
  disabled?: boolean;
  'data-testid'?: string;
  'aria-describedby'?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  /** Set when the hold may no longer count, even if the reason goes away again. */
  const spoiled = useRef(false);
  const heldFor = useRef(arg);
  const swallowClick = useRef(false);
  const latest = useRef(onHeld);
  const reason = action.blocked?.(arg) ?? null;
  // The bar does not start again under the same press once the hold has stopped counting.
  if (holding && (reason !== null || rest.disabled)) setHolding(false);

  // Before the draw is seen: a hold that ends now must meet the state that is on screen.
  useLayoutEffect(() => {
    latest.current = onHeld;
    if (reason !== null || rest.disabled || heldFor.current !== arg) spoiled.current = true;
  });
  useEffect(() => () => window.clearTimeout(timer.current), []);
  // A hold counts only while the owner can see the button.
  useEffect(() => {
    if (!holding) return;
    const hide = () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
      setHolding(false);
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [holding]);

  const start = () => {
    swallowClick.current = false;
    if (reason !== null || rest.disabled) return;
    window.clearTimeout(timer.current);
    spoiled.current = false;
    heldFor.current = arg;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      setHolding(false);
      swallowClick.current = true;
      if (!spoiled.current) latest.current();
    }, HOLD_MS);
  };
  /** True when a hold was on its way. */
  const cancel = () => {
    const early = timer.current !== undefined;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
    return early;
  };

  return (
    <Btn
      {...rest}
      action={action}
      arg={arg}
      className={[styles.hold, rest.className].filter(Boolean).join(' ')}
      data-look={rest.variant}
      data-holding={holding || undefined}
      onPointerDown={(event: PointerEvent) => {
        if (event.button === 0) start();
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onBlur={cancel}
      onContextMenu={(event: MouseEvent) => {
        if (timer.current !== undefined) event.preventDefault();
      }}
      onKeyDown={(event: KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') {
          if (event.key === 'Escape' && cancel()) event.stopPropagation();
          return;
        }
        event.preventDefault();
        if (!event.repeat) start();
      }}
      onKeyUp={(event: KeyboardEvent) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        if (cancel() || reason !== null) pressAction(action.name, arg);
      }}
      onClickCapture={(event: MouseEvent) => {
        // The click that ends a full hold is not a second press.
        if (!swallowClick.current) return;
        swallowClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <span className={styles.fill} aria-hidden="true" />
      <span className={styles.words}>{children}</span>
    </Btn>
  );
}
