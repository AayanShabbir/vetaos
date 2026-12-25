import { useEffect } from 'react';
import { pressAction, registerActions, type NamedAction } from '../../../../actions/namedActions';

/** Registers the buttons of a bay while it is on the screen. Keep the same array while nothing changed. */
export function useActions(actions: readonly NamedAction[]): void {
  useEffect(() => registerActions(actions), [actions]);
}

/** Props that make a kit row press a named action, the same way `ActionButton` does. */
export function pressProps(action: NamedAction, arg: string) {
  return {
    'data-action': action.name,
    'data-action-arg': arg,
    onClick: () => {
      pressAction(action.name, arg);
    },
  };
}
