import * as named from '../../actions/namedActions';

export interface ActionInfo {
  /** What it does, in the action's or its button's own words, or null when neither says. */
  label: string | null;
  /** Why it cannot run now. */
  blocked: string | null;
  /** True unless it is known to change only this window. */
  outside: boolean;
}

/** `describeAction` is asked for in namedActions.ts. Until it is there, the action's button is read. */
type Describe = (name: string, arg: string) => { label: string; blocked: string | null; outside?: boolean } | null;
const describe: unknown = Reflect.get(named, 'describeAction');

/**
 * The registry cannot say whether an action reaches outside the window. These are known not to;
 * every other name asks for a second Enter, so a new action is safe before anyone lists it here.
 */
const INSIDE: ReadonlySet<string> = new Set([
  'engine.openTab',
  'station.open',
  'shell.back',
  'shell.search',
  'shell.sidebar',
  'shell.command',
  'shell.keys',
  'needs.next',
  'theme.toggle',
  'motion.set',
  'sound.mute',
  'veta.toggle',
  'page.diagnostics',
  'page.diagnosticsClose',
  'page.reread',
  'system.show',
  'system.stopCancel',
  'system.readEngine',
  'system.stopRenew',
  'settings.open',
  'settings.connections.open',
  'settings.contrast.toggle',
  'settings.effects.set',
  'settings.harness.inspect',
  'settings.keys.check',
  'settings.keys.layer',
  'settings.motion.play',
  'settings.motion.reduce',
  'settings.name.clear',
  'settings.name.set',
  'settings.sound.play',
  'settings.sound.volume',
  'settings.sources.reread',
  'settings.start.play',
  'settings.theme.set',
  'settings.transparency.toggle',
  'brief.first',
  'brief.open',
  'brief.openBlock',
  'brief.openChange',
  'brief.phase',
  'inbox.look',
  'inbox.open',
  'inbox.pick',
  'knowledge.ask',
  'knowledge.cancelWrite',
  'knowledge.clearQuestion',
  'knowledge.closeReader',
  'knowledge.linkNote',
  'knowledge.markChecked',
  'knowledge.open',
  'knowledge.openConnections',
  'knowledge.openSection',
  'knowledge.previous',
  'knowledge.recheck',
  'knowledge.staleAfter',
  'knowledge.trailStep',
  'knowledge.wholeMap',
  'knowledge.zoomIn',
  'knowledge.zoomOut',
  'knowledge.zoomToNote',
  'cameras.choose',
  'cameras.close',
  'cameras.openSettings',
  'cameras.showFrame',
  'clipping.back',
  'clipping.chooseCaption',
  'clipping.choosePoint',
  'clipping.close',
  'clipping.openDraft',
  'clipping.openSettings',
  'clipping.resetPoints',
  'clipping.setIn',
  'clipping.setOut',
  'workshop.cameraView',
  'workshop.choosePart',
  'workshop.close',
  'workshop.closeFrame',
  'workshop.exampleView',
  'workshop.openFrame',
  'workshop.openSettings',
  // Never here: knowledge.confirmWrite, which sends a note away.
]);

/** The words of the shell's own actions that have no button. */
const OWN_LABELS: Record<string, string> = {
  'shell.back': 'Go back',
  'shell.command': 'Open the command line',
  'shell.keys': 'Show the keys of this screen',
  'needs.next': 'Go to the next thing that needs you',
  'theme.toggle': 'Switch between dark and light',
  'engine.openTab': 'Open an Engine tab',
  'page.reread': 'Read a source again',
};

/** Buttons whose text does not say what they do on its own, such as “Close Esc”. */
const BETTER_LABELS: Record<string, string> = {
  'page.diagnosticsClose': 'Close Diagnostics',
  'veta.toggle': 'Open or close Veta',
};

/** Actions without a button of their own on every screen, that need no word after their name. */
const TAKES_NOTHING: ReadonlySet<string> = new Set(['shell.back', 'shell.command', 'shell.keys', 'needs.next', 'theme.toggle', 'sound.mute']);

const buttonsOf = (name: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-action]')].filter((button) => button.dataset.action === name);
const labelOf = (button: HTMLElement) =>
  (button.getAttribute('aria-label') ?? button.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The arguments this screen's buttons give the action. */
export function actionArgs(name: string): { arg: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const button of buttonsOf(name)) {
    const arg = button.dataset.actionArg;
    if (arg && !seen.has(arg)) seen.set(arg, labelOf(button));
  }
  return [...seen].map(([arg, label]) => ({ arg, label }));
}

export function readAction(name: string, arg: string): ActionInfo {
  const buttons = buttonsOf(name);
  const button = buttons.find((item) => (item.dataset.actionArg ?? '') === arg);
  const told = typeof describe === 'function' ? (describe as Describe)(name, arg) : null;
  const label = BETTER_LABELS[name] ?? (button ? labelOf(button) : (OWN_LABELS[name] ?? told?.label ?? null));
  const outside = told?.outside ?? !INSIDE.has(name);

  let blocked = told?.blocked ?? null;
  if (!blocked && button?.getAttribute('aria-disabled') === 'true') blocked = button.title || 'Its button is off now.';
  // A button that is off is a check too, even though the registry would still run the action.
  if (!blocked && button?.matches(':disabled')) blocked = button.title || 'Its button is off now.';
  // The registry takes any word, and an action that does not know it does nothing without a sound.
  if (!blocked && !button && (buttons.length || TAKES_NOTHING.has(name))) {
    const args = actionArgs(name).map((item) => item.arg);
    if (args.length) {
      const which = `Say which one: ${args.slice(0, 6).join(', ')}${args.length > 6 ? ' and more' : ''}.`;
      blocked = arg ? `There is no “${arg}” here. ${which}` : which;
    } else if (arg) blocked = `“${name}” takes nothing after it.`;
  }
  return { label, blocked, outside };
}
