import { lazy, Suspense, useEffect, useRef } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DomainsProvider } from './data/domainsStore';
import { EngineProvider } from './data/engineStore';
import { DeferredViewportShell } from './shell/DeferredViewportShell';
import type { SolarStageLoader } from './shell/DeferredSolarStage';
import { StationProvider } from './shell/useStation';

const GalleryPage = lazy(() =>
  import('./gallery/GalleryPage').then((mod) => ({ default: mod.GalleryPage })),
);

function isGalleryPath(pathname: string): boolean {
  return pathname === '/gallery' || pathname === '/gallery/';
}

function ShellRoute({ loadSolarStage }: { loadSolarStage?: SolarStageLoader }) {
  return (
    <DomainsProvider>
      <EngineProvider>
        <StationProvider>
          <DeferredViewportShell loadSolarStage={loadSolarStage} />
        </StationProvider>
      </EngineProvider>
    </DomainsProvider>
  );
}

export function ProductionAppRoutes({ loadSolarStage }: { loadSolarStage?: SolarStageLoader } = {}) {
  const location = useLocation();
  const prevPathRef = useRef(location.pathname);

  useEffect(() => {
    const prev = prevPathRef.current;
    const curr = location.pathname;
    prevPathRef.current = curr;
    // Reload across the shell<->/gallery boundary because the Earth singleton lives in the shell.
    if (isGalleryPath(prev) !== isGalleryPath(curr)) {
      window.location.reload();
    }
  }, [location.pathname]);

  return (
    <Suspense
      fallback={
        <main role="status" aria-live="polite" aria-busy="true">
          Loading gallery
        </main>
      }
    >
      <Routes>
        <Route path="/gallery" element={<GalleryPage />} />
        <Route path="*" element={<ShellRoute loadSolarStage={loadSolarStage} />} />
      </Routes>
    </Suspense>
  );
}

export function App({ loadSolarStage }: { loadSolarStage?: SolarStageLoader } = {}) {
  return (
    <BrowserRouter>
      <ProductionAppRoutes loadSolarStage={loadSolarStage} />
    </BrowserRouter>
  );
}

export default App;
