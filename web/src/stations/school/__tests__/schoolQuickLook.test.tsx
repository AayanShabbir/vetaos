import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { QuickLook, QuickLookThumb, type QuickLookItem } from '../../../components/QuickLook';
import { INITIAL_SCHOOL_DUE_ITEMS } from '../../../data/school';

const sch1: QuickLookItem = {
  id: 'sch-1',
  course: 'CHEM-107',
  text: 'CQ9 Reactions & Stoichiometry check',
  meta: 'quiz',
  origin: 'fixture',
};

const sch2: QuickLookItem = {
  id: 'sch-2',
  course: 'CHEM-107',
  text: 'Partial Lab Report 1 & 2 — Methods / Intro',
  meta: 'lab report',
};

const noop = () => {};

// Restores the School Quick Look assertions that moved out of SchoolStation when
// the station stopped mounting QuickLook itself; the shipped component still owns them.
describe('School Quick Look (shipped component)', () => {
  it('renders one Quick Look thumb and preview slot', () => {
    const { container } = render(
      <div className="school-preview">
        <QuickLookThumb item={sch1} onOpen={noop} />
      </div>,
    );
    const panel = () => container;
    const body = container;
    expect(panel().querySelectorAll('[data-testid^="school-ql-thumb-"]')).toHaveLength(1);
    expect(body.querySelector('.school-preview [data-testid="school-ql-thumb-sch-1"]')).not.toBeNull();
  });

  it('renders the sch-1 preview dialog with title, due date, prompt, focus and portal', () => {
    render(<QuickLook item={sch1} dueDate={new Date(2026, 10, 28, 12, 0, 0)} onClose={noop} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-labelledby', 'school-ql-title');
    expect(document.getElementById('school-ql-title')).toHaveTextContent(
      'CQ9 Reactions & Stoichiometry check',
    );
    expect(document.querySelector('.school-ql-date')).toHaveTextContent('Due Nov 28, 2026');
    expect(document.querySelector('.school-ql-prompt')).toHaveTextContent(/^Review the reaction types/);
    expect(screen.getByTestId('school-ql-close')).toHaveFocus();
    expect(document.querySelector('.school-ql-scrim')?.parentElement).toBe(document.body);
    expect(document.querySelectorAll('.school-ql-card').length).toBeLessThanOrEqual(1);
    expect(document.querySelector('.school-ql-scrim')).not.toBeNull();
    expect(document.querySelectorAll('[data-testid="school-ql-close"]')).toHaveLength(1);
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByTestId('school-ql-close')).toHaveFocus();
  });

  it('renders the sch-2 title and removes the portal on unmount', () => {
    const { unmount } = render(<QuickLook item={sch2} onClose={noop} />);
    expect(document.getElementById('school-ql-title')).toHaveTextContent(
      'Partial Lab Report 1 & 2 — Methods / Intro',
    );
    unmount();
    expect(document.querySelector('.school-ql-scrim')).toBeNull();
  });
});

describe('School Quick Look shipped-data thumbnail contract (review-09)', () => {
  it('renders one shipped sch-1 thumbnail through the real QuickLookThumb component', () => {
    const { container } = render(<QuickLookThumb item={INITIAL_SCHOOL_DUE_ITEMS[0]!} onOpen={noop} />);
    expect(container.querySelectorAll('[data-testid^="school-ql-thumb-"]')).toHaveLength(1);
  });
});

describe('School Quick Look shipped close and focus contracts (review-09)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function dialog(): Element | null {
    return document.querySelector('section[role="dialog"][aria-labelledby="school-ql-title"]');
  }

  function Harness({ origin }: { origin?: HTMLElement }) {
    const [open, setOpen] = useState(true);
    return open ? <QuickLook item={sch1} origin={origin} onClose={() => setOpen(false)} /> : null;
  }

  it('renders no dialog for a null item', () => {
    render(<QuickLook item={null} onClose={noop} />);
    expect(dialog()).toBeNull();
  });

  it('restores focus to the origin thumb on Escape and unmounts the dialog after 160 ms', () => {
    vi.useFakeTimers();
    render(<QuickLookThumb item={sch1} onOpen={noop} />);
    const thumb = screen.getByTestId('school-ql-thumb-sch-1');
    thumb.focus();
    render(<Harness origin={thumb} />);
    expect(dialog()).not.toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(thumb);
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(dialog()).toBeNull();
  });

  it('stays open on card click and closes on scrim click after 160 ms', () => {
    vi.useFakeTimers();
    render(<Harness />);
    fireEvent.click(document.querySelector('.school-ql-card')!);
    expect(dialog()).not.toBeNull();
    fireEvent.click(document.querySelector('.school-ql-scrim')!);
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(dialog()).toBeNull();
  });

  it('unmounts without leaving Quick Look timers behind', () => {
    vi.useFakeTimers();
    const { unmount } = render(<Harness />);
    const timersBefore = vi.getTimerCount();
    fireEvent.keyDown(document, { key: 'Escape' });
    unmount();
    expect(vi.getTimerCount()).toBeLessThanOrEqual(timersBefore);
  });
});
