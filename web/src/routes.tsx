import { lazy, Suspense, type ComponentType, type ReactNode, useEffect, useRef } from 'react';
import { Route, Routes, useLocation } from 'react-router-dom';
import { DomainsProvider } from './data/domainsStore';
import { EngineProvider } from './data/engineStore';
import { desktopLedgerTransport } from './desktop/bridge';
import { LedgerProvider } from './ledger/ledgerStore';
import { StationProvider } from './shell/useStation';

const LabRoute = lazy(() => import('./lab/LabRoute'));

// Pages outside the shell.
function isGalleryPath(pathname: string): boolean {
  return pathname === '/gallery' || pathname === '/gallery/' || pathname.startsWith('/lab');
}

export interface AppRouteTreeProps {
  shell: ReactNode;
  gallery: ComponentType;
}

/** Shared route logic for the production lazy entry and the direct synchronous API. */
export function AppRouteTree({ shell, gallery: Gallery }: AppRouteTreeProps) {
  const location = useLocation();
  const prevPathRef = useRef(location.pathname);
  // Resolved per render: the preload bridge appears before the app boots, and tests set it per case.
  const ledgerTransport = desktopLedgerTransport();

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
          Loading
        </main>
      }
    >
      <Routes>
        <Route path="/gallery" element={<Gallery />} />
        <Route path="/lab/:name?" element={<LabRoute />} />
        <Route
          path="*"
          element={
            <DomainsProvider>
              <EngineProvider>
                <LedgerProvider transport={ledgerTransport ?? undefined}>
                  <StationProvider>{shell}</StationProvider>
                </LedgerProvider>
              </EngineProvider>
            </DomainsProvider>
          }
        />
      </Routes>
    </Suspense>
  );
}
