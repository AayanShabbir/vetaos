import { render, screen } from '@testing-library/react';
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

  it('never shows an unknown level as zero', () => {
    render(<VetaAvatar state="listening" />);
    const facts = screen.getByLabelText('What Veta is doing');
    expect(facts).toHaveTextContent('Your voiceUnknown');
    expect(facts).toHaveTextContent('DataUNKNOWN');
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
