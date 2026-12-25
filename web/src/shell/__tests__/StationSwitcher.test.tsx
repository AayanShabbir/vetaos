import { act, fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';
import * as knowledgeSelection from '../../stations/knowledge/knowledgeSelection';
import * as settingsSelection from '../../stations/settings/settingsSelection';

describe('StationSwitcher unmount & short fade contract', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('mounts only 1 station panel on initial render', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.querySelectorAll('[data-v4-panel]').length).toBe(1);
    expect(document.getElementById('panel-life')).toBeInTheDocument();
  });

  it('unmounts outgoing panel synchronously under reduced motion', () => {
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="dock-school"]')!);
    expect(document.getElementById('panel-life')).not.toBeInTheDocument();
    expect(document.getElementById('panel-school')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-v4-panel]').length).toBe(1);
  });

  it('fades outgoing and incoming (80ms, nothing moves) then unmounts outgoing panel', () => {
    const animateMock = vi.fn(() => ({
      cancel: vi.fn(),
      onfinish: null as (() => void) | null,
    }));
    HTMLElement.prototype.animate = animateMock as unknown as typeof HTMLElement.prototype.animate;

    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('[data-testid="dock-school"]')!);

    expect(animateMock).toHaveBeenCalledWith(
      [
        { opacity: 1 },
        { opacity: 0 },
      ],
      expect.objectContaining({ duration: 80 }),
    );
    expect(animateMock).toHaveBeenCalledWith(
      [
        { opacity: 0 },
        { opacity: 1 },
      ],
      expect.objectContaining({ duration: 80 }),
    );

    act(() => {
      vi.advanceTimersByTime(80);
    });

    expect(document.getElementById('panel-life')).not.toBeInTheDocument();
    expect(document.getElementById('panel-school')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-v4-panel]').length).toBe(1);
  });

  it('settles rapid switches with strictly 1 mounted panel', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="dock-school"]')!);
    fireEvent.click(document.querySelector('[data-testid="dock-fitness"]')!);
    fireEvent.click(document.querySelector('[data-testid="dock-money"]')!);

    act(() => {
      vi.advanceTimersByTime(200);
    });

    const panels = document.querySelectorAll('[data-v4-panel]');
    expect(panels.length).toBe(1);
    expect(document.getElementById('panel-money')).toBeInTheDocument();
  });

  it('D4 (M06): exiting KnowledgeStation receives isExiting=true so it does not re-anchor Saturn', () => {
    const focusSpy = vi.spyOn(knowledgeSelection, 'focusKnowledgeAnchor');

    render(
      <MemoryRouter initialEntries={['/?tab=knowledge']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(focusSpy).toHaveBeenCalledTimes(1);
    focusSpy.mockClear();

    fireEvent.click(document.querySelector('[data-testid="dock-school"]')!);

    expect(document.getElementById('panel-knowledge')).toHaveAttribute('aria-hidden', 'true');
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('D1 (M06): exiting SettingsStation receives isExiting=true so it does not re-anchor Mercury', () => {
    const focusSpy = vi.spyOn(settingsSelection, 'focusSettingsAnchor');
    const selectSpy = vi.spyOn(settingsSelection, 'selectSettings');

    render(
      <MemoryRouter initialEntries={['/?tab=settings']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(selectSpy).toHaveBeenCalledTimes(1);
    focusSpy.mockClear();
    selectSpy.mockClear();

    fireEvent.click(document.querySelector('[data-testid="dock-school"]')!);

    expect(document.getElementById('panel-settings')).toHaveAttribute('aria-hidden', 'true');
    expect(focusSpy).not.toHaveBeenCalled();
    expect(selectSpy).not.toHaveBeenCalled();
  });
});
