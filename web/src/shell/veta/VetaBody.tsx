import { useEffect, useState, useSyncExternalStore } from 'react';
import { TURN_3D, use3dTurn } from '../../hooks/use3dTurn';
import { useMotionLevel } from '../../motion';
import type { VetaState as BodyState } from '../../veta/avatar';
import { useStation } from '../useStation';
import { AvatarPlaceholder } from './AvatarPlaceholder';
import type { VetaChatSnapshot } from './chat';
import type { VetaState } from './client';
import styles from './VetaBody.module.css';
import type { RenderVetaAvatar, VetaAvatarProps } from './VetaPanel';

type Avatar = typeof import('../../veta/avatar');
const loadAvatar = (): Promise<Avatar> => import('../../veta/avatar');

/** Her face for each state of the chat. What has no face of its own stays calm: the line under her says it. */
const FACE: Record<VetaState, BodyState> = {
  offline: 'offline',
  idle: 'idle',
  thinking: 'thinking',
  working: 'thinking',
  speaking: 'speaking',
  waiting: 'idle',
  failed: 'alert',
};

/** The tools that run now, from the newest answer. Without a running answer there are none. */
export function readWork({ turns }: VetaChatSnapshot, modules: Avatar['MODULES']) {
  const running = turns.find((turn) => turn.status === 'running')?.tools.filter((tool) => tool.status === 'running') ?? [];
  const reads = modules.map((module) => module.id).filter((id) => running.some((tool) => tool.module === id));
  return { toolCalls: running.length, modules: reads };
}

function Body({ avatar, state, size }: VetaAvatarProps & { avatar: Avatar }) {
  const { veta } = useStation();
  const snapshot = useSyncExternalStore(veta.subscribe, veta.getSnapshot);
  const level = useMotionLevel();
  const still = level === 'still';
  // Her page takes the turn also when she stands still: the picture under it is not seen, so its context is let go.
  const turn = use3dTurn(size === 'page' ? TURN_3D.page : TURN_3D.dock, size === 'page' || !still);
  const work = readWork(snapshot, avatar.MODULES);

  if (still || !turn) return <avatar.VetaMark size={size === 'page' ? 192 : 128} modules={work.modules} />;
  return (
    <avatar.VetaAvatar
      state={FACE[state]}
      modules={work.modules}
      toolCalls={work.toolCalls}
      freshness={snapshot.client.feed}
      reducedMotion={level !== 'full'}
      caption={false}
    />
  );
}

/** Loads her when she is shown for the first time. Until then, and when that fails, the panel's own mark holds her place. */
function VetaBody({ load, ...props }: VetaAvatarProps & { load: () => Promise<Avatar> }) {
  const [avatar, setAvatar] = useState<Avatar | null>(null);
  useEffect(() => {
    let gone = false;
    load().then(
      (loaded) => {
        if (!gone) setAvatar(() => loaded);
      },
      (error: unknown) => console.warn('Veta could not be loaded', error),
    );
    return () => {
      gone = true;
    };
  }, [load]);
  return <div className={styles.body}>{avatar ? <Body avatar={avatar} {...props} /> : <AvatarPlaceholder />}</div>;
}

export const vetaBodyFrom =
  (load: () => Promise<Avatar>): RenderVetaAvatar =>
  (props) => <VetaBody load={load} {...props} />;

export const renderVetaBody = vetaBodyFrom(loadAvatar);
