import { Panel } from '../../../components/deck';
import { settingsFacts, SETTINGS_LICENSE_HREF, SETTINGS_SHIPPED_ATTRIBUTION } from '../../../settingsMetadata';
import { Facts, PaneLayout, useBox, useLocalSource, type PaneProps } from '../parts';
import styles from './About.module.css';

/** The layers of this repo, top first: folder, what it is, what it is written in. */
const LAYERS = [
  { id: 'web', name: 'The deck', made: 'React, TypeScript, Vite', folder: 'web/' },
  { id: 'desktop', name: 'Desktop shell', made: 'The window and its link', folder: 'desktop/' },
  { id: 'server', name: 'Local bridge', made: 'Python', folder: 'server.py' },
  { id: 'rust', name: 'Engine', made: 'Rust', folder: 'rust/' },
] as const;

function Stack({ width, height }: { width: number; height: number }) {
  const count = LAYERS.length;
  const words = 232;
  const half = Math.min((width - words - 48) / 2, height * 0.52, 520);
  const tilt = half * 0.42;
  const thick = 16;
  const step = Math.min((height - 2 * tilt - thick - 16) / (count - 1), tilt * 1.5);
  const cx = Math.max(half + 8, (width - words - 48) / 2);
  const top = (height - (2 * tilt + thick + step * (count - 1))) / 2;
  return (
    <svg className={styles.stack} width={width} height={height} aria-hidden="true">
      {/* Lowest first, so that each plate lies on the one below it. */}
      {[...LAYERS].reverse().map((layer, back) => {
        const index = count - 1 - back;
        const cy = top + tilt + index * step;
        const right = cx + half;
        return (
          <g key={layer.id} data-layer={layer.id}>
            {index < count - 1 ? (
              <path
                className={styles.post}
                d={[cx - half, cx, right].map((x) => `M${x} ${cy + (x === cx ? tilt : 0) + thick}v${step - thick}`).join('')}
              />
            ) : null}
            <path className={styles.side} d={`M${cx - half} ${cy}v${thick}L${cx} ${cy + tilt + thick}L${right} ${cy + thick}V${cy}L${cx} ${cy + tilt}Z`} />
            <path className={styles.face} d={`M${cx - half} ${cy}L${cx} ${cy - tilt}L${right} ${cy}L${cx} ${cy + tilt}Z`} />
            <path
              className={styles.rib}
              d={[0.25, 0.5, 0.75]
                .map((part) => `M${cx - half + half * part} ${cy + tilt * part}l${half} ${-tilt}M${cx - half + half * part} ${cy - tilt * part}l${half} ${tilt}`)
                .join('')}
            />
            <path className={styles.lead} d={`M${right} ${cy}H${right + 24}`} />
            <text x={right + 32} y={cy - 6}>
              {layer.name}
            </text>
            <text x={right + 32} y={cy + 12} className={styles.second}>
              {layer.made}
            </text>
            <text x={right + 32} y={cy + 28} className={styles.low}>
              {layer.folder}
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
                {layer.name}: {layer.made}, {layer.folder}
              </li>
            ))}
          </ul>
        </Panel>
      }
    />
  );
}
