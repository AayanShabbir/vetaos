import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog } from '../Dialog';

describe('Dialog', () => {
  it('renders when open, closes on Escape and close button', () => {
    const onClose = vi.fn();
    render(
      <Dialog open onClose={onClose} title="Confirm" testId="dlg">
        Body copy
      </Dialog>,
    );
    const dlg = screen.getByTestId('dlg');
    expect(dlg).toHaveTextContent('Confirm');
    expect(dlg).toHaveTextContent('Body copy');

    fireEvent.keyDown(dlg, { key: 'Escape' });
    fireEvent.click(screen.getByLabelText('Close dialog'));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('renders loading, empty, and error states', () => {
    const { rerender } = render(
      <Dialog open onClose={() => {}} title="D" loading testId="dlg">
        Body
      </Dialog>,
    );
    expect(screen.getByTestId('dlg').querySelector('[aria-busy="true"]')).toBeInTheDocument();

    rerender(
      <Dialog open onClose={() => {}} title="D" empty emptyText="Empty dlg" testId="dlg">
        Body
      </Dialog>,
    );
    expect(screen.getByTestId('dlg')).toHaveTextContent('Empty dlg');

    rerender(
      <Dialog open onClose={() => {}} title="D" error="Err dlg" testId="dlg">
        Body
      </Dialog>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Err dlg');
  });

  it('gives the focus back to what opened it', () => {
    const view = (open: boolean) => (
      <>
        <button type="button">Opener</button>
        <Dialog open={open} onClose={() => {}} title="D" testId="dlg">
          <input aria-label="Name" />
        </Dialog>
      </>
    );
    const { rerender } = render(view(false));
    screen.getByRole('button', { name: 'Opener' }).focus();
    rerender(view(true));
    screen.getByLabelText('Name').focus();
    rerender(view(false));
    expect(screen.queryByTestId('dlg')).toBeNull();
    expect(screen.getByRole('button', { name: 'Opener' })).toHaveFocus();
  });
});
