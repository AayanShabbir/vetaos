import { act, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';

describe('ViewportShell visibilitychange pause/resume (V1c)', () => {
  afterEach(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  });

  it('sets data-backdrop-owner to none when document.hidden becomes true and restores solar on false', () => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    const { container } = render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const shell = container.querySelector('#v4-viewport-shell');
    expect(shell).toHaveAttribute('data-backdrop-owner', 'solar');

    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(shell).toHaveAttribute('data-backdrop-owner', 'none');

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(shell).toHaveAttribute('data-backdrop-owner', 'solar');
  });
});
