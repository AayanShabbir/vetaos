import { fireEvent, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { HARNESS_TOTAL_COUNT } from '../../../data/engineProvenance';

describe('Engine System', () => {
  it('renders the rig, runtimes, security, optics, and storage cards', () => {
    render(
      <MemoryRouter initialEntries={['/engine/system']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.getElementById('panel-system')).toBeInTheDocument();
    expect(document.getElementById('system-rig')).toHaveTextContent('thedon');
    // Nothing on the rig is measured yet: no meter, no load line.
    expect(document.getElementById('system-rig')).toHaveTextContent('GTX 1660 · 6 GB');
    expect(document.querySelectorAll('#system-rig [role="meter"]')).toHaveLength(0);
    expect(document.querySelectorAll('#system-load polyline')).toHaveLength(0);
    expect(document.getElementById('system-load')).toHaveTextContent('Not read yet');
    expect(document.querySelectorAll('#system-runtime-rows tbody tr')).toHaveLength(8);
    expect(document.querySelectorAll('#system-security-posture li')).toHaveLength(5);
    expect(document.getElementById('sys-switch-earth-backdrop')).toBeInTheDocument();
    expect(document.getElementById('system-snapshot-date')).toHaveTextContent('Not read yet');
    expect(document.getElementById('system-storage')).toHaveTextContent('Not connected');
    expect(document.getElementById('system-knowledge-count')).toHaveTextContent('Not read yet');
    expect(document.getElementById('system-runtimes')).toHaveTextContent(`${HARNESS_TOTAL_COUNT} harnesses`);
  });

  it('toggles optics switches onto the document root', () => {
    render(
      <MemoryRouter initialEntries={['/engine/system']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.getElementById('sys-switch-motion')!);
    expect(document.getElementById('sys-switch-motion')).toHaveAttribute('aria-checked', 'true');
    expect(document.documentElement.getAttribute('data-motion')).toBe('reduced');

    fireEvent.click(document.getElementById('sys-switch-earth-backdrop')!);
    expect(document.documentElement.getAttribute('data-earth-backdrop')).toBe('off');

    fireEvent.click(document.getElementById('sys-switch-contrast')!);
    expect(document.documentElement.getAttribute('data-contrast')).toBe('more');

    fireEvent.click(document.getElementById('sys-switch-transparency')!);
    expect(document.documentElement.getAttribute('data-transparency')).toBe('reduced');
  });
});
