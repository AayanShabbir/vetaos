import { lazy } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { routerBase } from './publicPath';
import { AppRouteTree } from './routes';
import { DeferredViewportShell } from './shell/DeferredViewportShell';
import type { SolarStageLoader } from './shell/DeferredSolarStage';

const GalleryRoute = lazy(() =>
  import('./App').then((mod) => ({ default: mod.GalleryRoute })),
);

export function App({ loadSolarStage }: { loadSolarStage?: SolarStageLoader } = {}) {
  return (
    <BrowserRouter basename={routerBase()}>
      <AppRouteTree
        gallery={GalleryRoute}
        shell={<DeferredViewportShell loadSolarStage={loadSolarStage} />}
      />
    </BrowserRouter>
  );
}

export default App;
