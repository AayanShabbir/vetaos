import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { pressAction } from '../../../actions/namedActions';
import { Btn } from '../../../components/kit/kit';
import styles from './HoldBtn.module.css';

export const HOLD_MS = 900;

/**
 * A button that has to be held, with the pointer or with Enter or Space. A short press does nothing. A press
 * that comes from neither, such as from a screen reader, counts at once: the desktop app still asks. A real
 * mouse click always has a click count, so it never counts without its hold.
 */
export function HoldBtn({
  action,
  arg,
  disabled,
  title,
  children,
  onShort,
  ...rest
}: {
  /** The name of the action. */
  action: string;
  arg: string;
  disabled: boolean;
  title?: string;
  children: ReactNode;
  /** It was let go too early. */
  onShort: () => void;
  'data-testid'?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  /** A click that follows a pointer is the end of that hold, not a press of its own. */
  const touched = useRef(false);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const start = (pointer: boolean) => {
    if (disabled || timer.current !== undefined) return;
    touched.current = pointer;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      setHolding(false);
      pressAction(action, arg);
    }, HOLD_MS);
  };
  const stop = () => {
    if (timer.current === undefined) return;
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
    onShort();
  };
  const isKey = (event: KeyboardEvent) => event.key === 'Enter' || event.key === ' ';

  return (
    <Btn
      {...rest}
      variant="chosen"
      className={styles.hold}
      disabled={disabled}
      title={title}
      data-action={action}
      data-action-arg={arg}
      data-holding={holding || undefined}
      style={{ '--hold': `${HOLD_MS}ms` } as Record<string, string>}
      onPointerDown={(event) => event.button === 0 && start(true)}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onKeyDown={(event) => {
        if (!isKey(event)) return;
        event.preventDefault();
        if (!event.repeat) start(false);
      }}
      onKeyUp={(event) => {
        if (!isKey(event)) return;
        event.preventDefault();
        stop();
      }}
      onBlur={stop}
      onClick={(event) => {
        if (!touched.current && event.detail === 0) pressAction(action, arg);
        touched.current = false;
      }}
    >
      <span>{holding ? 'Keep holding' : children}</span>
    </Btn>
  );
}
