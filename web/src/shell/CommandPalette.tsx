import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { listActions, registerActions } from '../actions/namedActions';
import { readInitialOptics, useOptics } from '../hooks/useOptics';
import { readAction } from './command/actionInfo';
import { CommandBody } from './command/CommandBody';
import { KeySheet } from './command/KeySheet';
import { escapeInside, resetMode, setMode, useMode } from './command/mode';
import { nothingNeeds, type PlanContext } from './command/plan';
import { useCommandData } from './command/useCommandData';
import { usePerform } from './command/usePerform';
import styles from './CommandPalette.module.css';
import { useStation } from './useStation';

const NOTICE_MS = 5000;

const systemWantsLessMotion = () =>
  typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One dialog with three faces: search everything, the command line, and the keys of this screen. */
export function CommandPalette() {
  const { commandPaletteOpen: open, openCommandPalette, closeCommandPalette } = useStation();
  const { mode, line } = useMode();
  const { optics, setTheme } = useOptics();
  const { data, read } = useCommandData(open);
  const [notice, setNotice] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const afterLeave = useRef<(() => void) | null>(null);
  const lastNeed = useRef<string | null>(null);
  const jump = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      // What was opened by hand now must not be closed by a jump that is still on its way.
      jump.current?.abort();
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
      dialog.querySelector<HTMLElement>('input, button')?.focus();
      return;
    }
    if (dialog.open || dialog.hasAttribute('open')) {
      try {
        dialog.close();
      } catch {
        dialog.removeAttribute('open');
      }
    }
    resetMode();
    const then = afterLeave.current;
    afterLeave.current = null;
    then?.();
  }, [open]);

  // Another face takes the focused element away with the old one. The focus stays in the dialog.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (open && dialog && !dialog.contains(document.activeElement)) dialog.querySelector<HTMLElement>('input, button')?.focus();
  }, [mode, open]);

  /** Closes the dialog, then goes on: while it is open nothing behind it can take the focus. */
  const leave = useCallback(
    (then?: () => void) => {
      if (!dialogRef.current?.hasAttribute('open')) {
        then?.();
        return;
      }
      afterLeave.current = then ?? null;
      closeCommandPalette();
    },
    [closeCommandPalette],
  );
  const perform = usePerform(leave);

  const nextNeed = useCallback(async () => {
    if (jump.current) return;
    const mine = new AbortController();
    jump.current = mine;
    leave();
    try {
      const { needs } = await read();
      const { things, source, note } = needs;
      const sample = source === 'sample' ? ' Sample data.' : source === 'stale' ? ' From an old copy.' : '';
      if (source === 'unknown') return setNotice(`Not known if anything needs you. ${note ?? ''}`.trim());
      if (!things.length) return setNotice(`${nothingNeeds(needs)}${sample}`);
      const index = (things.findIndex((thing) => thing.id === lastNeed.current) + 1) % things.length;
      const thing = things[index]!;
      const outcome = mine.signal.aborted ? { dropped: true } : await perform({ do: 'open', thing }, mine.signal);
      // When the owner went on meanwhile it is only said, not opened, and the next `n` comes back to it.
      if (!('dropped' in outcome)) lastNeed.current = thing.id;
      setNotice(
        'failed' in outcome ? outcome.failed : `Needs you, ${index + 1} of ${things.length}: “${thing.title}”.${sample}`,
      );
    } finally {
      jump.current = null;
    }
  }, [leave, perform, read]);

  const toggleTheme = useCallback(() => {
    setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
    // setTheme tells only its own component; the others would put the old theme back later.
    window.dispatchEvent(new CustomEvent('veta:optics-sync', { detail: readInitialOptics() }));
  }, [setTheme]);

  // The keys, the command line and Veta all press these by name.
  useEffect(() => {
    const show = (next: 'command' | 'keys') => () => {
      setMode(next);
      openCommandPalette();
    };
    return registerActions([
      { name: 'shell.command', label: () => 'Open the command line', run: show('command') },
      { name: 'shell.keys', label: () => 'Show the keys of this screen', run: show('keys') },
      { name: 'needs.next', label: () => 'Go to the next thing that needs you', run: () => void nextNeed() },
      { name: 'theme.toggle', label: () => 'Switch between dark and light', run: toggleTheme },
    ]);
  }, [nextNeed, openCommandPalette, toggleTheme]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const context = useMemo<PlanContext>(
    () => ({
      data,
      actions: open ? listActions() : [],
      readAction,
      motion: { reduced: optics.reducedMotion, system: systemWantsLessMotion() },
    }),
    [data, open, optics.reducedMotion],
  );

  return (
    <>
      <dialog
        ref={dialogRef}
        id="command-palette"
        className={styles.palette}
        data-hud="on"
        data-mode={mode}
        aria-labelledby="command-palette-label"
        onCancel={(event) => {
          event.preventDefault();
          if (!escapeInside()) closeCommandPalette();
        }}
      >
        {open ? (
          <>
            {mode === 'keys' ? (
              <>
                <h1 id="command-palette-label" className={styles.sheetHead}>
                  Keys
                </h1>
                <KeySheet />
              </>
            ) : (
              <CommandBody key={mode} mode={mode} start={line} context={context} perform={perform} tell={setNotice} />
            )}
            <button
              id="command-palette-close"
              className={styles.close}
              type="button"
              data-testid="search-close"
              aria-label="Close"
              onClick={closeCommandPalette}
            >
              Esc
            </button>
          </>
        ) : null}
      </dialog>
      {/* The live region itself is always there; one that appears together with its text is often not read out. */}
      <div role="status">
        <p id="command-notice" className={styles.notice} data-hud="on" hidden={!notice}>
          {notice}
        </p>
      </div>
    </>
  );
}
