import compose from '../../../../../engine/deploy/rig/compose.rig.yml?raw';
import roles from '../../../../../modules/harnesses/roles.toml?raw';
import repo from '../../../../../modules/repos/vetaos.toml?raw';
import { Panel } from '../../../components/kit/kit';
import styles from './EngineSystemView.module.css';

/** The real checked-in files, bundled at build time so this view cannot drift from them. */
const FILES = [
  { path: 'modules/harnesses/roles.toml', meta: 'Who may run and dispatch what', text: roles },
  { path: 'modules/repos/vetaos.toml', meta: 'How this repository is checked', text: repo },
  { path: 'engine/deploy/rig/compose.rig.yml', meta: 'How the Engine runs on the Rig', text: compose },
];

export function ConfigFiles() {
  return (
    <div className={styles.files}>
      {FILES.map((file) => (
        <Panel key={file.path} className={styles.file} title={file.path} meta={`${file.meta} · Read-only`}>
          <pre className={styles.code} tabIndex={0}>
            {file.text}
          </pre>
        </Panel>
      ))}
    </div>
  );
}
