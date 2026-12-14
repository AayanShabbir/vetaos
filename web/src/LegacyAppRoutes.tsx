import { useEffect, useRef } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { DomainsProvider } from './data/domainsStore';
import { EngineProvider } from './data/engineStore';
import { GalleryPage } from './gallery/GalleryPage';
import { StationProvider } from './shell';
import { ViewportShell } from './shell/ViewportShell';

function isGalleryPath(pathname: string): boolean {
  return pathname === '/gallery' || pathname === '/gallery/';
}

function ShellRoute() {
  return (
    <DomainsProvider>
      <EngineProvider>
        <StationProvider>
          <ViewportShell />
        </StationProvider>
      </EngineProvider>
    </DomainsProvider>
  );
}

export function AppRoutes() {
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
    <Routes>
      <Route path="/gallery" element={<GalleryPage />} />
      <Route path="*" element={<ShellRoute />} />
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;
