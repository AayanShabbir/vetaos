import { lazy } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { AppRouteTree } from './routes';
import { DeferredViewportShell } from './shell/DeferredViewportShell';
import type { SolarStageLoader } from './shell/DeferredSolarStage';

const GalleryPage = lazy(() =>
  import('./gallery/GalleryPage').then((mod) => ({ default: mod.GalleryPage })),
);

export function App({ loadSolarStage }: { loadSolarStage?: SolarStageLoader } = {}) {
  return (
    <BrowserRouter>
      <AppRouteTree
        gallery={GalleryPage}
        shell={<DeferredViewportShell loadSolarStage={loadSolarStage} />}
      />
    </BrowserRouter>
  );
}

export default App;
