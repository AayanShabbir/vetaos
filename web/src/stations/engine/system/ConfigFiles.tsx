import compose from '../../../../../engine/deploy/rig/compose.rig.yml?raw';
import roles from '../../../../../modules/harnesses/roles.toml?raw';
import repo from '../../../../../modules/repos/vetaos.toml?raw';
import { Panel } from '../../../components/deck';
import { fromCode } from './SystemCards';
import styles from './SystemCards.module.css';

/** The real checked-in files, bundled at build time so this view cannot drift from them. */
export const FILES = [
  { id: 'roles', path: 'modules/harnesses/roles.toml', meta: 'Who may run and dispatch what', text: roles },
  { id: 'repo', path: 'modules/repos/vetaos.toml', meta: 'How this repository is checked', text: repo },
  { id: 'compose', path: 'engine/deploy/rig/compose.rig.yml', meta: 'How the Engine runs on the Rig', text: compose },
] as const;

export type FileId = (typeof FILES)[number]['id'];

export function ConfigFiles({ id, className }: { id: FileId; className?: string }) {
  const file = FILES.find((item) => item.id === id)!;
  return (
    <Panel className={className} title={file.path} source={fromCode(`${file.meta}. Read-only.`)}>
      <pre className={styles.code} tabIndex={0} aria-label={file.path}>
        {file.text}
      </pre>
    </Panel>
  );
}
