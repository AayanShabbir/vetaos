import { lazy } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { routerBase } from './publicPath';
import { AppRouteTree } from './routes';
import { renderVetaBody } from './shell/veta/VetaBody';
import { ViewportShell } from './shell/ViewportShell';

const GalleryRoute = lazy(() =>
  import('./App').then((mod) => ({ default: mod.GalleryRoute })),
);

export function App() {
  return (
    <BrowserRouter basename={routerBase()}>
      <AppRouteTree gallery={GalleryRoute} shell={<ViewportShell renderAvatar={renderVetaBody} />} />
    </BrowserRouter>
  );
}

export default App;
