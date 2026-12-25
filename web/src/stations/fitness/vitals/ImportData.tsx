import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Btn } from '../../../components/kit/kit';
import styles from './Vitals.module.css';

const size = (bytes: number) =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(0)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;

/** A button that opens the file chooser and hands the file on. It never opens the file itself. */
export function ChooseFile({ label, onFiles }: { label: string; onFiles: (files: readonly File[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Btn onClick={() => input.current?.click()}>{label}</Btn>
      <input
        ref={input}
        type="file"
        accept=".zip,.xml"
        hidden
        aria-label="Apple Health export"
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])]);
          // So that choosing the same file again still counts as a choice.
          event.target.value = '';
        }}
      />
    </>
  );
}

const STEPS = [
  { title: 'On the iPhone', text: 'Open Health, tap your picture, then Export All Health Data.' },
  { title: 'Send it to this Mac', text: 'AirDrop or a cable. The file is called export.zip.' },
  { title: 'Choose the file', text: 'Drop it here, or press the button.' },
];

const hasFiles = (event: Pick<DragEvent, 'dataTransfer'> | globalThis.DragEvent) =>
  Boolean(event.dataTransfer && [...event.dataTransfer.types].includes('Files'));

/**
 * Hands one file on, from the chooser or dropped anywhere on the panel, and says so. It lives with the
 * whole panel, not with the empty state: a newer file is dropped on a screen that already shows data.
 */
export function useHandOver(data: unknown, onImport?: (file: File) => void) {
  const [over, setOver] = useState(false);
  const [message, setMessage] = useState({ text: '', data });
  const setSaid = (text: string) => setMessage({ text, data });

  const take = (files: readonly File[]) => {
    const [file] = files;
    if (!file) return;
    if (files.length > 1) {
      setSaid(`That was ${files.length} files. Give one file: export.zip.`);
      return;
    }
    setSaid(`Passed on: ${file.name}, ${size(file.size)}. It stays on this Mac.`);
    onImport?.(file);
  };

  // Without this a file that lands beside the panel would replace the whole app in the window.
  useEffect(() => {
    const keep = (event: globalThis.DragEvent) => {
      if (hasFiles(event)) event.preventDefault();
    };
    window.addEventListener('dragover', keep);
    window.addEventListener('drop', keep);
    return () => {
      window.removeEventListener('dragover', keep);
      window.removeEventListener('drop', keep);
    };
  }, []);

  const dropProps = onImport
    ? {
        onDragOver: (event: DragEvent) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          setOver(true);
        },
        onDragLeave: (event: DragEvent) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        },
        onDrop: (event: DragEvent) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          setOver(false);
          take([...event.dataTransfer.files]);
        },
      }
    : {};
  // Once new data is on the screen, the word about the file that brought it is old.
  const said = over ? 'Let go to pass the file on.' : message.data === data ? message.text : '';
  return { over, said, take, dropProps };
}

export function ImportData({
  over,
  said,
  onFiles,
}: {
  over: boolean;
  said: string;
  /** Without it this build cannot take a file, and no control is shown. */
  onFiles?: (files: readonly File[]) => void;
}) {
  return (
    <div className={styles.import}>
      <h3 className={styles.importTitle}>Bring in Apple Health data</h3>
      <ol className={styles.steps}>
        {STEPS.map((step, i) => (
          <li key={step.title}>
            <span className={styles.stepNumber} aria-hidden="true">
              {i + 1}
            </span>
            <strong>{step.title}</strong>
            <span>{step.text}</span>
          </li>
        ))}
      </ol>
      {onFiles ? (
        <div className={styles.drop} data-testid="vitals-drop">
          <p>{over ? 'Let go to pass the file on' : 'Drop export.zip here'}</p>
          <ChooseFile label="Choose the file" onFiles={onFiles} />
        </div>
      ) : (
        <p className={styles.why}>This build cannot take the file yet.</p>
      )}
      <p className={styles.stays}>The file never leaves this Mac. It is read here and sent nowhere.</p>
      <p className={styles.said} role="status">
        {said}
      </p>
    </div>
  );
}
