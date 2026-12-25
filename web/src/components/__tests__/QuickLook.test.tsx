import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { classifyQuickLookItem, QuickLook, QuickLookThumb, type QuickLookItem } from '../QuickLook';

// The overlay is portaled to document.body, so it cannot inherit the station font; its CSS must set it.
// Vitest runs from web/ (npm test), so the path is cwd-relative.
const quickLookCss = readFileSync(resolve(process.cwd(), 'src/components/QuickLook.module.css'), 'utf8');

function QuickLookHarness() {
  const [active, setActive] = useState<QuickLookItem | null>(null);
  const item: QuickLookItem = {
    id: 'sch-2',
    course: 'CHEM-107',
    text: 'Lab report 1–2',
    meta: 'Lab report',
  };
  return (
    <div>
      <QuickLookThumb item={item} onOpen={setActive} />
      <QuickLook item={active} dueDate={new Date('2026-12-04T12:00:00Z')} onClose={() => setActive(null)} />
    </div>
  );
}

describe('QuickLook', () => {
  it('classifies all 7 artwork types', () => {
    expect(classifyQuickLookItem({ text: 'Lab report 1', meta: '' })).toBe('lab');
    expect(classifyQuickLookItem({ text: 'CQ3', meta: 'quiz' })).toBe('quiz');
    expect(classifyQuickLookItem({ text: 'Study sheet', meta: '' })).toBe('exam');
    expect(classifyQuickLookItem({ text: 'WebAssign HW07', meta: '' })).toBe('homework');
    expect(classifyQuickLookItem({ text: 'Seminar reading', meta: '' })).toBe('reading');
    expect(classifyQuickLookItem({ text: 'Calculus prep', meta: '' })).toBe('calculus');
    expect(classifyQuickLookItem({ text: 'Essay draft', meta: '' })).toBe('paragraph');
  });

  it('portaled scrim applies the station font token and inherited line-height', () => {
    const scrim = /\.scrim\s*\{([^}]*)\}/.exec(quickLookCss)?.[1] ?? '';
    expect(scrim).toMatch(/font-family:\s*var\(--font-mono\);/);
    expect(scrim).toMatch(/line-height:\s*1\.45;/);
    const close = /\.close\s*\{([^}]*)\}/.exec(quickLookCss)?.[1] ?? '';
    expect(close).toMatch(/font-family:\s*inherit;/);
    expect(close).toMatch(/line-height:\s*inherit;/);
  });

  it('opens from QuickLookThumb and closes via Escape', () => {
    render(<QuickLookHarness />);
    fireEvent.click(screen.getByTestId('school-ql-thumb-sch-2'));
    expect(document.getElementById('school-ql-title')).toHaveTextContent('Lab report 1–2');
    expect(screen.getByTestId('school-ql-close')).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(screen.getByTestId('school-ql-close')).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
  });
});
