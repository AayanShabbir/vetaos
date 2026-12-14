import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.resetModules();
  window.history.replaceState({}, '', '/');
});

describe('shared app route composition', () => {
  it('keeps the AppRoutes export usable under production mode for direct routes', async () => {
    vi.resetModules();
    vi.stubEnv('DEV', false);
    const { AppRoutes } = await import('../../App');
    expect(AppRoutes).toBeTypeOf('function');

    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.getElementById('panel-school')).toBeInTheDocument();
    expect(document.documentElement.dataset.domain).toBe('school');
    expect(document.documentElement.dataset.space).toBe('apple');
  });

  it('routes the production App and direct AppRoutes through the same route behavior', async () => {
    vi.resetModules();
    vi.stubEnv('DEV', false);
    const { App, AppRoutes } = await import('../../App');
    expect(AppRoutes).toBeTypeOf('function');

    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.getElementById('panel-orbital')).toBeInTheDocument();
    expect(document.documentElement.dataset.domain).toBe('engine');
    cleanup();

    window.history.replaceState({}, '', '/engine/map');
    render(<App />);
    expect(document.getElementById('panel-orbital')).toBeInTheDocument();
    expect(document.documentElement.dataset.domain).toBe('engine');
  });

  it('resolves /gallery through the shared route logic synchronously for direct calls', async () => {
    vi.resetModules();
    vi.stubEnv('DEV', false);
    const { AppRoutes } = await import('../../App');
    expect(AppRoutes).toBeTypeOf('function');

    render(
      <MemoryRouter initialEntries={['/gallery']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const gallery = document.querySelector('[data-testid="route-gallery"]');
    expect(gallery).toHaveTextContent('VetaOS components');
    expect(document.getElementById('prism-dock')).not.toBeInTheDocument();
  });
});
