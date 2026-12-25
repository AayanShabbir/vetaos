import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BodyLab from '../index';

beforeEach(() => void vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null));
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});
const open = (query: string) => {
  window.history.replaceState(null, '', `/lab/body${query}`);
  return render(<BodyLab />);
};

describe('body lab page', () => {
  it('opens on the muscle in the address', async () => {
    open('?muscle=lats');
    await screen.findByRole('status');
    expect(screen.getByRole('button', { name: 'Lats' }).closest('tr')).toHaveAttribute('aria-selected', 'true');
  });

  it.each(['?muscle=foo', '?muscle=__proto__', '?muscle=', '?state=foo'])('ignores %s', async (query) => {
    const { container } = open(query);
    await screen.findByRole('status');
    expect(screen.getByRole('button', { name: 'Quads' })).toBeInTheDocument();
    expect(container.querySelector('tr[aria-selected="true"]')).toBeNull();
  });
});
