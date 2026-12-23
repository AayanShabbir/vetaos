import type { ButtonHTMLAttributes } from 'react';
import { pressAction, type NamedAction } from './namedActions';

export interface ActionButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick'> {
  action: NamedAction;
  arg?: string;
}

/** A blocked button stays focusable and says why, instead of going silent. */
export function ActionButton({ action, arg = '', children, title, ...rest }: ActionButtonProps) {
  const reason = action.blocked?.(arg) ?? null;
  return (
    <button
      type="button"
      {...rest}
      data-action={action.name}
      data-action-arg={arg || undefined}
      aria-disabled={reason ? true : undefined}
      title={reason ?? title}
      onClick={() => pressAction(action.name, arg)}
    >
      {children}
    </button>
  );
}
