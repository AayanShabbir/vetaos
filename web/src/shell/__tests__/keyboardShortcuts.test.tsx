import { fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';

describe('Global keyboard shortcuts', () => {
  it('switches stations with Cmd+1..7', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { key: '2', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('school');

    fireEvent.keyDown(window, { key: '6', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('engine');

    fireEvent.keyDown(window, { key: '7', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('settings');
  });

  it('toggles Spotlight (Cmd+Space), Veta (Cmd+J), and Command Palette (Cmd+K)', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { code: 'Space', metaKey: true });
    expect(document.getElementById('veta-spotlight')).not.toHaveAttribute('hidden');

    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    expect(document.getElementById('veta-ai-drawer')).not.toHaveAttribute('hidden');

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    expect(document.getElementById('command-palette')).toHaveAttribute('open');
  });

  it('switches Engine tabs with bare 1..7 when not typing in an input', () => {
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { key: '2' });
    expect(document.getElementById('panel-plan')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '3' });
    expect(document.getElementById('panel-pipelines')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: '7' });
    expect(document.getElementById('panel-system')).toBeInTheDocument();

    const input = document.createElement('input');
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: '1' });
    expect(document.getElementById('panel-system')).toBeInTheDocument();
    input.remove();
  });

  it('respects Escape layered priority: CommandPalette -> Spotlight -> Veta -> leaveEngine', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    // Enter Engine from School
    fireEvent.keyDown(window, { key: '6', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('engine');

    // Open all 3 overlays
    fireEvent.keyDown(window, { key: 'j', metaKey: true });
    fireEvent.keyDown(window, { code: 'Space', metaKey: true });
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    // 1. Escape closes Command Palette
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.getElementById('command-palette')).not.toHaveAttribute('open');
    expect(document.getElementById('veta-spotlight')).not.toHaveAttribute('hidden');

    // 2. Escape closes Spotlight
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.getElementById('veta-spotlight')).toHaveAttribute('hidden');
    expect(document.getElementById('veta-ai-drawer')).not.toHaveAttribute('hidden');

    // 3. Escape closes Veta
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.getElementById('veta-ai-drawer')).toHaveAttribute('hidden');
    expect(document.documentElement.dataset.domain).toBe('engine');

    // 4. Escape exits Engine back to previousStation (School)
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).toBe('school');
  });

  it('switches from life to school on Ctrl+Alt+2 (matching legacy meta+1..7)', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.documentElement.dataset.domain).toBe('life');
    fireEvent.keyDown(window, { key: '2', ctrlKey: true, altKey: true });
    expect(document.documentElement.dataset.domain).toBe('school');
  });

  it('leaves engine to previousStation on Escape even when an input is focused', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { key: '6', metaKey: true });
    expect(document.documentElement.dataset.domain).toBe('engine');

    const input = document.createElement('input');
    document.body.appendChild(input);
    input.focus();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).toBe('school');
    input.remove();
  });

  it('closes the palette on one Escape without leaving Engine', () => {
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.keyDown(window, { key: 'k', metaKey: true });
    const input = document.getElementById('command-palette-input');
    expect(input).toBeTruthy();
    fireEvent.keyDown(input!, { key: 'Escape' });
    expect(document.getElementById('command-palette')).not.toHaveAttribute('open');
    expect(document.documentElement.dataset.domain).toBe('engine');
    expect(document.getElementById('panel-orbital')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).not.toBe('engine');
  });
});
