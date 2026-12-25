import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Radial } from './Radial';

const items = [
  { name: 'run.pause', label: 'Pause' },
  { name: 'run.approve', label: 'Approve', blocked: 'the tests have not passed' },
  { name: 'run.stop', label: 'Stop' },
];

function open(list = items) {
  const onPick = vi.fn();
  const onClose = vi.fn();
  const view = render(
    <Radial at={{ x: 300, y: 300 }} items={list} label="Run" onPick={onPick} onClose={onClose} />,
  );
  return { onPick, onClose, ...view };
}

describe('Radial', () => {
  it('presses an action by its number', async () => {
    const { onPick } = open();
    await userEvent.keyboard('3');
    expect(onPick).toHaveBeenCalledExactlyOnceWith('run.stop');
    await userEvent.keyboard('8');
    expect(onPick).toHaveBeenCalledTimes(1);
  });

  it('keeps a blocked action in reach, says why, and does not press it', async () => {
    const { onPick } = open();
    await userEvent.keyboard('2');
    const item = screen.getByRole('menuitem', { name: 'Approve' });
    expect(item).toHaveFocus();
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Approve: blocked, the tests have not passed')).toBeInTheDocument();
    await userEvent.click(item);
    await userEvent.keyboard('{Enter}');
    expect(onPick).not.toHaveBeenCalled();
  });

  it('goes around with the arrows and presses with Enter once', async () => {
    const { onPick } = open();
    expect(screen.getByRole('menuitem', { name: 'Pause' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByRole('menuitem', { name: 'Stop' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}{Enter}');
    expect(onPick).toHaveBeenCalledExactlyOnceWith('run.pause');
  });

  it('closes on Escape and on a press outside, and gives focus back', async () => {
    const button = document.body.appendChild(document.createElement('button'));
    button.focus();
    const { onClose, unmount } = open();
    expect(button).not.toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.pointerDown(document.body);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.pointerDown(screen.getByRole('menu'));
    expect(onClose).toHaveBeenCalledTimes(2);
    unmount();
    expect(button).toHaveFocus();
    button.remove();
  });

  it('closes on Escape when focus is no longer in the wheel', () => {
    const { onClose } = open();
    (document.activeElement as HTMLElement).blur();
    expect(document.body).toHaveFocus();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('closes when Tab leaves it, and Tab goes on from the button that opened it', async () => {
    function Page() {
      const [shown, setShown] = useState(false);
      return (
        <>
          <button onClick={() => setShown(true)}>Open</button>
          <button>Next</button>
          {shown ? (
            <Radial
              at={{ x: 300, y: 300 }}
              items={items}
              label="Run"
              onPick={vi.fn()}
              onClose={() => setShown(false)}
            />
          ) : null}
        </>
      );
    }
    render(<Page />);
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('menuitem', { name: 'Pause' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  });

  it('describes a blocked action with text on the page, not only with aria-description', () => {
    open();
    const item = screen.getByRole('menuitem', { name: 'Approve' });
    const text = document.getElementById(item.getAttribute('aria-describedby') ?? '');
    expect(text).toHaveTextContent('Blocked: the tests have not passed');
    expect(screen.getByRole('menuitem', { name: 'Stop' })).not.toHaveAttribute('aria-describedby');
  });

  it('tells a screen reader that there are more actions than the wheel shows', () => {
    open(
      Array.from({ length: 10 }, (_, index) => ({ name: `n${index}`, label: `Action ${index}` })),
    );
    expect(screen.getByRole('menu', { name: 'Run, 8 of 10 actions shown' })).toBeInTheDocument();
  });

  it('shows every label in a small space too', () => {
    vi.stubGlobal('innerWidth', 360);
    open();
    vi.unstubAllGlobals();
    expect(screen.getByRole('menu')).toHaveAttribute('data-compact');
    for (const { label } of items) expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('holds eight actions and says when there are more', () => {
    open(
      Array.from({ length: 10 }, (_, index) => ({ name: `n${index}`, label: `Action ${index}` })),
    );
    expect(screen.getAllByRole('menuitem')).toHaveLength(8);
    expect(screen.getByText('8 of 10 actions shown')).toBeInTheDocument();
  });
});
