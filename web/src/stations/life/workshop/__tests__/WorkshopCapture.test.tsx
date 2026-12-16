import { createRef } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { WorkshopCapture } from '../index';

describe('WorkshopCapture (P8 camera states)', () => {
  it('defaults to deny-by-default resting: dimmed saved frame label, one Go live control, no auto-arm', () => {
    const onGoLive = vi.fn();
    render(<WorkshopCapture savedFrame={{ timeLabel: '14:02' }} onGoLive={onGoLive} />);

    const region = screen.getByRole('region', { name: 'Workshop camera' });
    expect(region).toHaveAttribute('data-capture-state', 'off');
    expect(within(region).getByText('Saved frame · 14:02')).toBeInTheDocument();
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Go live' })).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(onGoLive).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    expect(onGoLive).toHaveBeenCalledTimes(1);
  });

  it('resting without a saved frame shows a plain plate, never calls it saved or live', () => {
    render(<WorkshopCapture />);

    expect(screen.getByTestId('workshop-plate')).toHaveTextContent('No frame saved yet');
    expect(screen.queryByText(/saved frame/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
    expect(screen.getByText('Nothing captures until you choose Go live.')).toBeInTheDocument();
    expect(screen.getByText('Remote frame sharing is off and not offered.')).toBeInTheDocument();
  });

  it('arming shows progress and keeps Stop visible without claiming live', () => {
    const onStop = vi.fn();
    render(<WorkshopCapture state="arming" onStop={onStop} />);

    expect(screen.getByRole('region', { name: 'Workshop camera' })).toHaveAttribute(
      'data-capture-state',
      'arming',
    );
    expect(screen.getByText('Arming camera…')).toBeInTheDocument();
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('live shows the live indicator, a preview slot, and Stop; Escape calls onStop; no timestamp word', () => {
    const onStop = vi.fn();
    const videoRef = createRef<HTMLVideoElement>();
    render(<WorkshopCapture state="live" onStop={onStop} videoRef={videoRef} />);

    expect(screen.getByRole('region', { name: 'Workshop camera' })).toHaveAttribute(
      'data-capture-state',
      'live',
    );
    const indicator = screen.getByTestId('workshop-live-indicator');
    expect(indicator).toHaveAttribute('aria-label', 'Live camera indicator');
    expect(indicator).toHaveAttribute('data-state', 'live');
    expect(screen.getByLabelText('Live camera preview').tagName).toBe('VIDEO');
    expect(videoRef.current?.tagName).toBe('VIDEO');
    expect(screen.queryByText(/saved frame/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d{1,2}:\d{2}/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('released clears the indicator in the same render and offers Go live again', () => {
    const onGoLive = vi.fn();
    render(<WorkshopCapture state="released" onGoLive={onGoLive} />);

    expect(screen.getByRole('region', { name: 'Workshop camera' })).toHaveAttribute(
      'data-capture-state',
      'released',
    );
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
    expect(screen.getByText('Camera off · device released')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go live' }));
    expect(onGoLive).toHaveBeenCalledTimes(1);
  });

  it('permission denied gives one-sentence reason, Settings path, last frame, and no retry or camera switch', () => {
    render(
      <WorkshopCapture
        state="permission-denied"
        savedFrame={{ timeLabel: '14:02' }}
        deniedReason="Camera permission is denied, so the bench cannot start."
        settingsPath="System Settings › Privacy & Security › Camera"
      />,
    );

    expect(screen.getByText('Camera permission is denied, so the bench cannot start.')).toBeInTheDocument();
    expect(screen.getByTestId('workshop-settings-path')).toHaveTextContent(
      'System Settings › Privacy & Security › Camera',
    );
    expect(screen.getByText('Saved frame · 14:02')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByText(/retry|try again|switch camera/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
  });

  it('device unavailable states the reason on a plain plate with no Go live control', () => {
    render(<WorkshopCapture state="device-unavailable" />);

    expect(screen.getByText('No camera is available. Connect a camera, then reopen Workshop.')).toBeInTheDocument();
    expect(screen.getByTestId('workshop-plate')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Go live' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
  });

  it('frozen shows elapsed seconds, frame time and suppression line, never drawn as live', () => {
    const onStop = vi.fn();
    render(
      <WorkshopCapture state="frozen" frozenSeconds={6} frameTimeLabel="14:02" onStop={onStop} />,
    );

    expect(screen.getByText('Frozen · 6s')).toBeInTheDocument();
    expect(screen.getByText('Frame 14:02')).toBeInTheDocument();
    expect(screen.getByText('Inference suppressed: frames are not arriving.')).toBeInTheDocument();
    expect(screen.queryByTestId('workshop-live-indicator')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });
});
