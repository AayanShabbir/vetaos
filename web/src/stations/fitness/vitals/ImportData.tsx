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

export function ImportData({ onImport }: { onImport?: (file: File) => void }) {
  const [over, setOver] = useState(false);
  const [said, setSaid] = useState('');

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

  // Without this a file that lands beside the area would replace the whole app in the window.
  useEffect(() => {
    const keep = (event: globalThis.DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    window.addEventListener('dragover', keep);
    window.addEventListener('drop', keep);
    return () => {
      window.removeEventListener('dragover', keep);
      window.removeEventListener('drop', keep);
    };
  }, []);

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setOver(false);
    take([...event.dataTransfer.files]);
  };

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
      {onImport ? (
        <div
          className={styles.drop}
          data-over={over ? '' : undefined}
          data-testid="vitals-drop"
          onDragOver={(event) => {
            event.preventDefault();
            setOver(true);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
          }}
          onDrop={onDrop}
        >
          <p>{over ? 'Let go to pass the file on' : 'Drop export.zip here'}</p>
          <ChooseFile label="Choose the file" onFiles={take} />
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
