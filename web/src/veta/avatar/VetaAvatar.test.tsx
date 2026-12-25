import { act, render, screen } from '@testing-library/react';
import { VetaAvatar } from './VetaAvatar';
import { VetaMark } from './VetaMark';

// jsdom has no WebGL2: this is the page a machine without 3D gets.
describe('VetaAvatar without WebGL2', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => vi.restoreAllMocks());

  it('says her state and every fact in words', () => {
    render(<VetaAvatar state="thinking" modules={['money', 'engine']} toolCalls={2} freshness="LIVE" />);
    expect(screen.getByRole('status')).toHaveTextContent('Thinking');
    const facts = screen.getByLabelText('What Veta is doing');
    expect(facts).toHaveTextContent('Money, Engine');
    expect(facts).toHaveTextContent('Tool calls2');
    expect(facts).toHaveTextContent('LIVE');
    expect(facts).toHaveAttribute('tabindex', '0');
    expect(screen.getByText(/3D is off here/)).toBeInTheDocument();
  });

  it('draws the voice level beside the word only while she listens', () => {
    const { container, rerender } = render(<VetaAvatar state="listening" level={0.4} />);
    expect(container.querySelector('figcaption [aria-hidden="true"] > span')).toHaveStyle({ transform: 'scaleX(0.4)' });
    rerender(<VetaAvatar state="speaking" level={0.4} />);
    expect(container.querySelector('figcaption [style]')).toBeNull();
  });

  it('never shows an unknown level as zero', () => {
    render(<VetaAvatar state="listening" />);
    const facts = screen.getByLabelText('What Veta is doing');
    expect(facts).toHaveTextContent('Your voiceUnknown');
    expect(facts).toHaveTextContent('DataUNKNOWN');
  });

  it('says that calls and reads are unknown when nobody told her, and shows a real count in every state', () => {
    const { rerender } = render(<VetaAvatar state="thinking" level={Number.NaN} />);
    const facts = screen.getByLabelText('What Veta is doing');
    expect(facts).toHaveTextContent('Tool callsUnknown');
    expect(facts).toHaveTextContent('ReadsUnknown');
    rerender(<VetaAvatar state="speaking" level={Number.NaN} toolCalls={2} modules={[]} />);
    expect(facts).toHaveTextContent('Tool calls2');
    expect(facts).toHaveTextContent('ReadsNothing');
    expect(facts).toHaveTextContent('Her voiceUnknown');
  });

  it('says how old stale data is, and says so when the age is not known', () => {
    vi.useFakeTimers({ now: Date.parse('2026-01-03T02:00:00Z') });
    try {
      const { rerender } = render(<VetaAvatar state="idle" freshness="STALE" asOf="2026-01-02T00:00:00Z" />);
      const facts = screen.getByLabelText('What Veta is doing');
      expect(facts).toHaveTextContent('DataSTALE · 1d');
      rerender(<VetaAvatar state="idle" freshness="STALE" asOf="2026-01-03T01:59:00Z" />);
      expect(facts).toHaveTextContent('DataSTALE · 1m');
      // It goes on counting while nothing else changes.
      act(() => void vi.advanceTimersByTime(120_000));
      expect(facts).toHaveTextContent('DataSTALE · 3m');
      rerender(<VetaAvatar state="idle" freshness="STALE" />);
      expect(facts).toHaveTextContent('DataSTALE · age not known');
      rerender(<VetaAvatar state="idle" freshness="SAMPLE" asOf="2026-01-02T00:00:00Z" />);
      expect(facts).toHaveTextContent(/DataSAMPLE$/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves her words out when the page says them itself, with no empty tab stop', () => {
    const { container } = render(<VetaAvatar state="thinking" caption={false} />);
    expect(container.querySelector('figcaption')).toBeNull();
    expect(container.querySelector('[tabindex]')).toBeNull();
    expect(screen.getByRole('figure', { name: 'Veta, Thinking' })).toBeInTheDocument();
    expect(screen.getByText('3D is off here.')).toBeInTheDocument();
  });

  it('uses the label of the caller and removes its canvas on unmount', () => {
    const { container, unmount } = render(<VetaAvatar state="speaking" level={0.5} label="Reads the plan aloud" />);
    expect(screen.getByRole('status')).toHaveTextContent('Speaking');
    expect(screen.getByRole('status')).toHaveTextContent('Reads the plan aloud');
    expect(container.querySelectorAll('canvas')).toHaveLength(1);
    unmount();
    expect(document.querySelectorAll('canvas')).toHaveLength(0);
  });

  it('draws the mark with seven ticks and lights the ones that are read', () => {
    const { container } = render(<VetaMark modules={['life']} title="Veta" />);
    expect(screen.getByRole('img', { name: 'Veta' })).toBeInTheDocument();
    expect(container.querySelectorAll('path')).toHaveLength(8);
    expect(container.querySelectorAll('[data-lit]')).toHaveLength(1);
  });
});
