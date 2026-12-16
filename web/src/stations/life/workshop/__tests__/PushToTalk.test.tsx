import { fireEvent, render, screen, within } from '@testing-library/react';
import { PushToTalk } from '../index';

describe('PushToTalk (P8 push-to-talk states)', () => {
  it('defaults to one large hold target with pointer hold start and release', () => {
    const onHoldStart = vi.fn();
    const onHoldEnd = vi.fn();
    render(<PushToTalk onHoldStart={onHoldStart} onHoldEnd={onHoldEnd} />);

    const region = screen.getByRole('region', { name: 'Push-to-talk' });
    expect(region).toHaveAttribute('data-ptt-state', 'idle');
    const pad = within(region).getByRole('button', { name: /hold to talk/i });
    expect(pad).toHaveAttribute('aria-pressed', 'false');
    expect(within(region).getByText('or hold Space')).toBeInTheDocument();

    fireEvent.pointerDown(pad);
    expect(onHoldStart).toHaveBeenCalledTimes(1);
    fireEvent.pointerUp(pad);
    expect(onHoldEnd).toHaveBeenCalledTimes(1);
  });

  it('supports spacebar hold-to-talk without repeat and releases on keyup', () => {
    const onHoldStart = vi.fn();
    const onHoldEnd = vi.fn();
    render(<PushToTalk onHoldStart={onHoldStart} onHoldEnd={onHoldEnd} />);

    fireEvent.keyDown(window, { code: 'Space', key: ' ' });
    expect(onHoldStart).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { code: 'Space', key: ' ', repeat: true });
    expect(onHoldStart).toHaveBeenCalledTimes(1);
    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    expect(onHoldEnd).toHaveBeenCalledTimes(1);
  });

  it('holding shows the pressed target and release stops it', () => {
    const onHoldEnd = vi.fn();
    render(<PushToTalk state="holding" onHoldEnd={onHoldEnd} />);

    expect(screen.getByRole('region', { name: 'Push-to-talk' })).toHaveAttribute(
      'data-ptt-state',
      'holding',
    );
    expect(screen.getByRole('button', { name: /release to stop/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByText(/listening/i)).toBeInTheDocument();
    fireEvent.keyUp(window, { code: 'Space', key: ' ' });
    expect(onHoldEnd).toHaveBeenCalledTimes(1);
  });

  it('renders the created PTT result as an inert P2 draft labelled draft and not sent, with no send control', () => {
    const onDraftDiscard = vi.fn();
    render(
      <PushToTalk
        state="draft"
        draft={{ id: 'draft-1', durationLabel: '00:04' }}
        onDraftDiscard={onDraftDiscard}
      />,
    );

    const draft = screen.getByTestId('ptt-draft');
    expect(draft).toHaveTextContent('Draft · 00:04 · not sent');
    expect(draft).toHaveTextContent('Saved only as a draft. Nothing is uploaded or transcribed.');
    const buttons = screen.getAllByRole('button');
    expect(buttons.some((b) => /send|submit|upload|publish|transcribe/i.test(b.textContent ?? ''))).toBe(
      false,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));
    expect(onDraftDiscard).toHaveBeenCalledWith('draft-1');
  });

  it('microphone permission denied shows reason and Settings path with no retry', () => {
    render(<PushToTalk state="permission-denied" />);

    expect(
      screen.getByText('Microphone permission is denied, so push-to-talk cannot start.'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('ptt-settings-path')).toHaveTextContent(
      'System Settings › Privacy & Security › Microphone',
    );
    expect(screen.queryByRole('button', { name: /hold to talk/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/retry|try again/i)).not.toBeInTheDocument();
  });

  it('microphone unavailable disables hold-to-talk and states the reason', () => {
    render(<PushToTalk state="device-unavailable" />);

    expect(
      screen.getByText('No microphone is available. Connect a microphone, then reopen Workshop.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /hold to talk/i })).not.toBeInTheDocument();
  });
});
