import { GalleryPage } from './gallery/GalleryPage';
import { AppRouteTree } from './routes';
import { ViewportShell } from './shell/ViewportShell';

/** Direct synchronous route API composing the shared route logic with the eager shell. */
export function AppRoutes() {
  return <AppRouteTree gallery={GalleryPage} shell={<ViewportShell />} />;
}

/** Lazy route boundary for the standalone gallery route. */
export function GalleryRoute() {
  return <GalleryPage />;
}
