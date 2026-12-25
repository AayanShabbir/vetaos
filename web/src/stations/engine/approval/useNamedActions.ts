import { useLayoutEffect } from 'react';
import { registerActions, type NamedAction } from '../../../actions/namedActions';

/**
 * Keeps this screen's buttons known by name. They are entered again with each draw, before it can be
 * seen, so a press never meets the check or the commit of the draw before.
 */
export function useNamedActions(actions: readonly NamedAction[]) {
  useLayoutEffect(() => registerActions(actions));
}
