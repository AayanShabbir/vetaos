import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../../App';
import { resetLifeSelection } from '../../lifeSelection';
import { WorkshopLifeMount, WorkshopProject } from '../index';

describe('Workshop pinned project inside Life (P8 placement)', () => {
  beforeEach(() => {
    localStorage.clear();
    resetLifeSelection();
  });

  it('is reachable from the Life station as a pinned project and opens off/not armed', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const trigger = screen.getByTestId('workshop-pinned-project');
    expect(trigger).toHaveTextContent('Workshop');
    expect(trigger).toHaveTextContent(/pinned project/i);
    expect(trigger).toHaveTextContent(/camera off/i);
    expect(screen.queryByTestId('workshop-capture')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    const surface = screen.getByTestId('workshop-surface');
    expect(surface).toHaveAttribute('role', 'dialog');
    expect(surface).toHaveAttribute('aria-label', 'Workshop');
    expect(screen.getByTestId('workshop-capture')).toHaveAttribute('data-capture-state', 'off');
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
    expect(screen.getByText('Nothing captures until you choose Go live.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
    expect(screen.queryByTestId('workshop-surface')).not.toBeInTheDocument();
  });

  it('mount defaults to resting, deny-by-default and never auto-arms', () => {
    const onGoLive = vi.fn();
    render(<WorkshopLifeMount onGoLive={onGoLive} savedFrame={{ timeLabel: '14:02' }} />);

    expect(screen.getByTestId('workshop-pinned-project')).toHaveTextContent(/camera off/i);
    expect(onGoLive).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('workshop-pinned-project'));
    expect(screen.getByText('Saved frame · 14:02')).toBeInTheDocument();
    expect(onGoLive).not.toHaveBeenCalled();
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
  });

  it('places Stop before the push-to-talk target in the hands-busy surface', () => {
    render(
      <WorkshopProject
        captureState="live"
        onStop={() => undefined}
        onHoldStart={() => undefined}
        onHoldEnd={() => undefined}
      />,
    );

    const stop = screen.getByRole('button', { name: 'Stop' });
    const ptt = screen.getByRole('button', { name: /hold to talk/i });
    expect(
      Boolean(stop.compareDocumentPosition(ptt) & Node.DOCUMENT_POSITION_FOLLOWING),
    ).toBe(true);
    expect(screen.getByText('Remote frame sharing is off and not offered.')).toBeInTheDocument();
  });
});
