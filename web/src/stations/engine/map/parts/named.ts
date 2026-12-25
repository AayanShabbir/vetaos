import { pressAction } from '../../../../actions/namedActions';

/** Makes a hand-drawn button press a named action, with the same marks an ActionButton has. */
export const named = (name: string, arg: string) => ({
  'data-action': name,
  'data-action-arg': arg,
  onClick: () => {
    pressAction(name, arg);
  },
});
