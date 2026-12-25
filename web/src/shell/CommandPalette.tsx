import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ENGINE_TAB_LABELS, ENGINE_TAB_ORDER, STATIONS } from '../data/shell';
import { useOptics } from '../hooks/useOptics';
import { useStation } from './useStation';
import styles from './CommandPalette.module.css';

interface PaletteCommand {
  id: string;
  label: string;
  hint: string;
  run: () => void;
}

export function CommandPalette() {
  const { commandPaletteOpen, closeCommandPalette, selectStation, selectEngineTab } =
    useStation();
  const { optics, setTheme, setGlass, setReducedMotion } = useOptics();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (commandPaletteOpen) {
      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) {
          try {
            dialog.showModal();
          } catch {
            dialog.setAttribute('open', '');
          }
        }
      } else {
        dialog.setAttribute('open', '');
      }
      inputRef.current?.focus();
    } else if (dialog.open || dialog.hasAttribute('open')) {
      if (typeof dialog.close === 'function') {
        try {
          dialog.close();
        } catch {
          dialog.removeAttribute('open');
        }
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [commandPaletteOpen]);

  const commands = useMemo<PaletteCommand[]>(() => {
    const stationCmds: PaletteCommand[] = STATIONS.map((s) => ({
      id: `station-${s.id}`,
      label: `Go to ${s.label}`,
      hint: `Cmd+${s.shortcut}`,
      run: () => selectStation(s.id),
    }));
    const engineCmds: PaletteCommand[] = ENGINE_TAB_ORDER.map((tab, idx) => ({
      id: `engine-${tab}`,
      label: `Engine: ${ENGINE_TAB_LABELS[tab]}`,
      hint: `${idx + 1}`,
      run: () => selectEngineTab(tab),
    }));
    const opticsCmds: PaletteCommand[] = [
      {
        id: 'optics-theme',
        label: `Theme: ${optics.theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}`,
        hint: 'Optics',
        run: () => setTheme(optics.theme === 'dark' ? 'light' : 'dark'),
      },
      {
        id: 'optics-glass-crystal',
        label: 'Glass: Crystal',
        hint: 'Optics',
        run: () => setGlass('crystal'),
      },
      {
        id: 'optics-glass-frosted',
        label: 'Glass: Frosted',
        hint: 'Optics',
        run: () => setGlass('frosted'),
      },
      {
        id: 'optics-glass-solid',
        label: 'Glass: Solid',
        hint: 'Optics',
        run: () => setGlass('solid'),
      },
      {
        id: 'optics-motion',
        label: `Motion: ${optics.reducedMotion ? 'Enable Full Motion' : 'Reduce Motion'}`,
        hint: 'Accessibility',
        run: () => setReducedMotion(!optics.reducedMotion),
      },
    ];
    return [...stationCmds, ...engineCmds, ...opticsCmds];
  }, [
    selectStation,
    selectEngineTab,
    optics.theme,
    optics.reducedMotion,
    setTheme,
    setGlass,
    setReducedMotion,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q),
    );
  }, [commands, query]);

  const execute = (cmd: PaletteCommand | undefined) => {
    if (!cmd) return;
    cmd.run();
    setQuery('');
    setActiveIdx(0);
    closeCommandPalette();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) =>
        filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
      );
    } else if (e.key === 'Enter') {
      e.preventDefault();
      execute(filtered[activeIdx]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeCommandPalette();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      id="command-palette"
      className={`v4-command-palette ${styles.commandPalette}`}
      data-hud="on"
      aria-labelledby="command-palette-label"
      onCancel={(e) => {
        e.preventDefault();
        closeCommandPalette();
      }}
    >
      <div className={`v4-cmd-header ${styles.cmdHeader}`}>
        <span className={`v4-cmd-search-icon ${styles.cmdSearchIcon}`} aria-hidden="true">
          &gt;
        </span>
        <label id="command-palette-label" className="sr-only" htmlFor="command-palette-input">
          Command palette search
        </label>
        <input
          ref={inputRef}
          id="command-palette-input"
          className={`v4-cmd-input ${styles.cmdInput}`}
          type="search"
          placeholder="Jump to sector, harness, glass preset, or theme…"
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActiveIdx(0);
          }}
          onKeyDown={handleKeyDown}
        />
        <button
          id="command-palette-close"
          className={styles.cmdClose}
          type="button"
          data-testid="search-close"
          aria-label="Close command palette"
          onClick={closeCommandPalette}
        >
          Esc
        </button>
      </div>

      <div className={`v4-cmd-body ${styles.cmdBody}`}>
        <div id="cmd-scope-banner" className={`v4-cmd-scope-banner ${styles.cmdScopeBanner}`} hidden />
        <ul
          id="command-palette-results"
          className={`v4-cmd-results ${styles.cmdResults}`}
          role="listbox"
          aria-label="Command results"
        >
          {filtered.map((cmd, idx) => (
            <li key={cmd.id} role="option" aria-selected={idx === activeIdx}>
              <button
                type="button"
                className={`${styles.cmdItem} ${idx === activeIdx ? styles.cmdItemActive : ''}`}
                onClick={() => execute(cmd)}
              >
                <span>{cmd.label}</span>
                <span className={styles.cmdItemHint}>{cmd.hint}</span>
              </button>
            </li>
          ))}
        </ul>
        <div
          id="command-palette-empty"
          className={`v4-cmd-empty ${styles.cmdEmpty}`}
          hidden={filtered.length > 0}
        >
          <p>No matching sectors, harnesses, or controls.</p>
        </div>
      </div>

      <footer className={`v4-cmd-footer ${styles.cmdFooter}`}>
        <span>↑/↓ Navigate</span>
        <span>Enter Open</span>
        <span>Esc Dismiss</span>
      </footer>
    </dialog>
  );
}
