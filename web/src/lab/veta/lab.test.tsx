import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import VetaLab from './index';

const open = (query = '') =>
  render(
    <MemoryRouter initialEntries={[`/lab/veta${query}`]}>
      <VetaLab />
    </MemoryRouter>,
  );

describe('Veta lab', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('starts the motion button where the system is, and lets it be switched off', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    open();
    const button = screen.getByRole('button', { name: 'Reduced motion is on' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Reduced motion is off' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('survives a bad address and measures nothing without a frame', () => {
    open('?state=toString&level=loud&calls=');
    expect(screen.getByTestId('veta-avatar')).toHaveAttribute('data-state', 'idle');
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(screen.getByText('Not measured')).toBeInTheDocument();
  });
});
