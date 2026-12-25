import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Btn, Segments } from '../../components/kit/kit';
import { AthenaDrawer } from '../../shell/AthenaDrawer';
import { StationProvider, useStation } from '../../shell/useStation';
import { offlineClient } from '../../shell/veta/client';
import { VetaPage } from '../../shell/veta/VetaPage';
import styles from './dock.module.css';
import { SCENE_IDS, sceneAsk, scriptedClient, type SceneId } from './scriptedClient';

type View = 'dock' | 'page';
type ClientId = 'scripted' | 'offline';

const isScene = (value: string | null): value is SceneId => SCENE_IDS.some((id) => id === value);

function Stage({ view, first }: { view: View; first: SceneId | null }) {
  const { openAthena, veta, vetaScreen } = useStation();

  // ?state= plays one scene on load, for pictures. The timer lets StrictMode's double mount play it once.
  useEffect(() => {
    if (!first) return;
    const timer = setTimeout(() => veta.send(sceneAsk(first), vetaScreen), 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load
  }, []);

  return (
    <>
      <div className={styles.controls} role="group" aria-label="Scenes">
        {SCENE_IDS.map((id) => (
          <Btn key={id} onClick={() => veta.send(sceneAsk(id), vetaScreen)}>
            {id}
          </Btn>
        ))}
        {view === 'dock' ? <Btn onClick={() => openAthena()}>Open the dock</Btn> : null}
      </div>
      <div className={styles.stage}>{view === 'page' ? <VetaPage /> : <AthenaDrawer />}</div>
    </>
  );
}

/** /lab/dock?view=dock|page&client=scripted|offline&state=<scene>. The real dock and page, with written answers. */
export default function DockLab() {
  const [params] = useSearchParams();
  const [view, setView] = useState<View>(params.get('view') === 'page' ? 'page' : 'dock');
  const [client, setClient] = useState<ClientId>(params.get('client') === 'offline' ? 'offline' : 'scripted');
  const state = params.get('state');
  return (
    <StationProvider vetaClient={client === 'scripted' ? scriptedClient : offlineClient}>
      <main className={styles.lab} data-hud="on">
        <header className={styles.controls}>
          <h1 className={styles.title}>Lab: Veta dock</h1>
          <span>SAMPLE · every answer on this page is written by hand</span>
          <Segments
            ariaLabel="View"
            options={[
              { value: 'dock', label: 'Dock' },
              { value: 'page', label: 'Page' },
            ]}
            value={view}
            onSelect={setView}
          />
          <Segments
            ariaLabel="Client"
            options={[
              { value: 'scripted', label: 'Scripted client' },
              { value: 'offline', label: 'Offline client' },
            ]}
            value={client}
            onSelect={setClient}
          />
        </header>
        <Stage view={view} first={isScene(state) ? state : null} />
      </main>
    </StationProvider>
  );
}
