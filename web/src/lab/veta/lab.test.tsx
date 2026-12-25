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

  it('never offers motion while the system asks for less, whatever the address says', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    open('?motion=full');
    const button = screen.getByRole('button', { name: 'Reduced motion: set by the system' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: 'Reduced motion is off' })).not.toBeInTheDocument();
  });

  it('lets the button ask for less motion and take that back when the system asks for nothing', () => {
    open('?motion=reduced');
    fireEvent.click(screen.getByRole('button', { name: 'Reduced motion is on' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reduced motion is off' }));
    expect(screen.getByRole('button', { name: 'Reduced motion is on' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('survives a bad address and measures nothing without a frame', () => {
    open('?state=toString&level=loud&calls=');
    expect(screen.getByTestId('veta-avatar')).toHaveAttribute('data-state', 'idle');
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(screen.getByText('Not measured')).toBeInTheDocument();
  });
});
