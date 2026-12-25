import { useLayoutEffect } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter, MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { useKeyboardShortcuts } from '../../../hooks/useKeyboardShortcuts';
import { AthenaDrawer } from '../../AthenaDrawer';
import { StationProvider, useStation, type StationContextValue } from '../../useStation';
import { VetaPage } from '../VetaPage';

let station: StationContextValue;
function Probe() {
  useKeyboardShortcuts();
  const value = useStation();
  useLayoutEffect(() => {
    station = value;
  });
  return <div id="school-list" />;
}

function start(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <StationProvider>
        <Probe />
        <AthenaDrawer />
      </StationProvider>
    </MemoryRouter>,
  );
}
const open = (path: string) => act(() => station.openPlace(path));
const press = (key: string, metaKey = false) => fireEvent.keyDown(window, { key, metaKey });

describe('opening a source', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('goes Back to the station it was opened from', () => {
    start('/school');
    press('6', true);
    expect(station.activeDomain).toBe('engine');
    open('/money');
    expect(station.activeDomain).toBe('money');
    press('Escape');
    expect(station.activeDomain).toBe('engine');
  });

  it('gives a station its scroll place back after Engine, and does not pull the focus into the drawer', () => {
    start('/school?ai=open');
    const list = document.getElementById('school-list')!;
    list.scrollTop = 120;
    expect(document.getElementById('veta-ai-input')).toHaveFocus();
    open('/engine/plan');
    list.scrollTop = 0;
    const elsewhere = document.body.appendChild(document.createElement('button'));
    elsewhere.focus();
    act(() => station.leaveEngine());
    expect(station.activeDomain).toBe('school');
    expect(list.scrollTop).toBe(120);
    expect(elsewhere).toHaveFocus();
    elsewhere.remove();
  });

  it('shows the pane that the path names, or the first one when it names none', () => {
    start('/school');
    open('/life?life=week');
    expect(station.activeSubTabs.life).toBe('week');
    open('/school?school=courses');
    expect(station.activeSubTabs).toMatchObject({ life: 'week', school: 'courses' });
    open('/life');
    expect(station.activeSubTabs.life).toBe('today');
  });

  it('keeps the address and the pane together after a tab press and after Back', async () => {
    window.history.replaceState(null, '', '/school');
    render(
      <BrowserRouter>
        <StationProvider>
          <Probe />
        </StationProvider>
      </BrowserRouter>,
    );
    open('/school?school=courses');
    act(() => station.selectSubTab('school', 'calendar'));
    open('/school?school=courses');
    expect(window.location.search).toBe('?school=courses');
    expect(station.activeSubTabs.school).toBe('courses');

    await act(async () => {
      const popped = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
      window.history.back();
      await popped;
    });
    expect(window.location.pathname + window.location.search).toBe('/school');
    expect(station.activeSubTabs.school).toBe('board');
  });
});

describe('Cmd+J and Spotlight while the Veta page is open', () => {
  it('uses the page, and leaves no drawer open behind it', async () => {
    render(
      <MemoryRouter initialEntries={['/veta?ai=open']}>
        <StationProvider>
          <Probe />
          <VetaPage />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(station.athenaOpen).toBe(false);
    press('j', true);
    expect(station.athenaOpen).toBe(false);
    expect(document.getElementById('veta-page-input')).toHaveFocus();
    act(() => station.openAthena('From Spotlight'));
    expect(station.athenaOpen).toBe(false);
    expect(await screen.findByText('From Spotlight')).toBeInTheDocument();
  });
});
