import { Panel } from '../../../components/deck';
import { settingsFacts, SETTINGS_LICENSE_HREF, SETTINGS_SHIPPED_ATTRIBUTION } from '../../../settingsMetadata';
import { Facts, PaneLayout, useBox, useLocalSource, type PaneProps } from '../parts';
import styles from './About.module.css';

/** The parts of this repo, from the one you look at down: its folder, what it is written in, what it does. */
const LAYERS = [
  { id: 'web', name: 'The deck', made: 'React and TypeScript', folder: 'web/', does: 'Every screen. This is the part you see' },
  { id: 'desktop', name: 'Desktop shell', made: 'Electron', folder: 'desktop/', does: 'The window, and the link to this machine' },
  { id: 'server', name: 'Local bridge', made: 'Python', folder: 'server.py', does: 'Reads workspaces. It can only read' },
  { id: 'engine', name: 'Engine', made: 'Python', folder: 'engine/', does: 'Plans tasks and keeps the run ledger' },
  { id: 'runner', name: 'Runner', made: 'Python', folder: 'runner/', does: 'Runs each task in its own container' },
  { id: 'rust', name: 'Tools', made: 'Rust', folder: 'rust/', does: 'GitHub, health, review and the stop' },
] as const;

const WORDS = 320;
const ROW = 64;

function Stack({ width, height }: { width: number; height: number }) {
  const count = LAYERS.length;
  const thick = 12;
  const half = Math.max(80, Math.min((width - WORDS - 56) / 2, (height - thick - 24 - ROW * (count - 1)) / 0.84, 560));
  const tilt = half * 0.42;
  const step = Math.min((height - 2 * tilt - thick - 24) / (count - 1), 120);
  const cx = Math.max(half + 8, (width - WORDS - 56) / 2);
  const top = (height - (2 * tilt + thick + step * (count - 1))) / 2;
  return (
    <svg className={styles.stack} width={width} height={height} aria-hidden="true">
      {/* Lowest first, so that each plate lies on the one below it. */}
      {[...LAYERS].reverse().map((layer, back) => {
        const index = count - 1 - back;
        const cy = Math.round(top + tilt + index * step);
        const right = Math.round(cx + half);
        return (
          <g key={layer.id} data-layer={layer.id}>
            <path className={styles.side} d={`M${cx - half} ${cy}v${thick}L${cx} ${cy + tilt + thick}L${right} ${cy + thick}V${cy}L${cx} ${cy + tilt}Z`} />
            <path className={styles.face} d={`M${cx - half} ${cy}L${cx} ${cy - tilt}L${right} ${cy}L${cx} ${cy + tilt}Z`} />
            {index === 0 ? (
              <path
                className={styles.rib}
                d={[0.25, 0.5, 0.75]
                  .map((part) => `M${cx - half + half * part} ${cy + tilt * part}l${half} ${-tilt}M${cx - half + half * part} ${cy - tilt * part}l${half} ${tilt}`)
                  .join('')}
              />
            ) : null}
            <path className={styles.lead} d={`M${right} ${cy + 0.5}h32`} />
            <text x={right + 44} y={cy + 1}>
              {layer.name}
            </text>
            <text x={right + 44} y={cy + 17} className={styles.second}>
              {layer.does}
            </text>
            <text x={right + 44} y={cy + 33} className={styles.low}>
              {layer.folder} · {layer.made}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function About({ note, ...pane }: PaneProps & { note: string }) {
  const local = useLocalSource();
  const [ref, box] = useBox(720, 560);
  const rows = settingsFacts('about').map((row) => ({
    ...row,
    value:
      row.id === 'open-source-licenses' ? (
        <a className={styles.link} data-testid="settings-about-license-link" href={SETTINGS_LICENSE_HREF}>
          View third-party notices
        </a>
      ) : (
        SETTINGS_SHIPPED_ATTRIBUTION
      ),
  }));
  return (
    <PaneLayout
      pane={pane}
      controls={
        <>
          <p className={styles.note} data-testid="settings-about-note">
            {note}
          </p>
          <Facts testId="settings-about-rows" rowTestId="settings-about-row" rows={rows} />
        </>
      }
      hero={
        <Panel hero title="What it is built from" source={{ ...local, reason: 'The folders of this repo. Not a health check.' }}>
          <div ref={ref} className={styles.stage}>
            <Stack {...box} />
          </div>
          <ul className="sr-only">
            {LAYERS.map((layer) => (
              <li key={layer.id}>
                {layer.name}: {layer.does}. {layer.made}, {layer.folder}
              </li>
            ))}
          </ul>
        </Panel>
      }
    />
  );
}
