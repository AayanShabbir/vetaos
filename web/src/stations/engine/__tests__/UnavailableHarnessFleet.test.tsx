import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FleetTable } from '../fleet/parts/FleetTable';
import { harnessRecords, liveHarnessNamesOf, UNAVAILABLE_ID_PREFIX } from '../../../data/engineProvenance';
import { useEffect } from 'react';
import { EngineMapProvider, resolveHarness, useEngineMap } from '../../../data/engineMapStore';
import { FleetInspector } from '../fleet/parts/FleetInspector';
import { UNAVAILABLE_HARNESS_LABEL } from '../../../data/harnesses';

// Recorded incoming payload (same shape as the live task feed): one task still attributed to Cursor.
const RECORDED_PAYLOAD = [{ task_id: 'live-7731', workspace_id: 'ws-live', harness: 'Cursor', status: 'running' }];

describe('Fleet harnesses with a recorded Unavailable harness payload (G5)', () => {
  it('shows the record as Unavailable harness, with no sprite and not as a row option', () => {
    const harnesses = harnessRecords(liveHarnessNamesOf(RECORDED_PAYLOAD)).map((h) => resolveHarness(h.id, {}));
    const { container } = render(
      <FleetTable harnesses={harnesses} selectedHarnessId="" onSelectHarness={() => {}} />,
    );

    // The record is kept and labelled, not dropped or relabelled.
    expect(screen.getAllByText(UNAVAILABLE_HARNESS_LABEL).length).toBeGreaterThan(0);
    const row = container.querySelector(`[data-harness="${UNAVAILABLE_ID_PREFIX}Cursor"]`);
    expect(row).not.toBeNull();
    expect(row!.querySelector('[data-harness-sprite]')).toBeNull();
    // Visible, but not an option: no role, focus or click target.
    expect(row!.closest('tr')).toBeNull();
    expect(row!.getAttribute('aria-disabled')).toBe('true');
    expect(container.querySelectorAll('tbody tr').length).toBe(8);
    expect(container.querySelector('[data-harness="unavailable:Cursor"][aria-selected]')).toBeNull();
    expect(container.querySelectorAll('[data-harness-sprite]').length).toBe(8);
    // Header counts come from the fixture (5 mapped, 3 unmapped), not hardcoded text.
    expect(screen.getByText(/5 mapped · 3 unmapped/)).toBeTruthy();
  });

  it('does not select an unavailable row on click, and it has no button or tab stop', () => {
    const harnesses = harnessRecords(['Cursor']).map((h) => resolveHarness(h.id, {}));
    const onSelect = vi.fn();
    const { container } = render(
      <FleetTable harnesses={harnesses} selectedHarnessId="" onSelectHarness={onSelect} />,
    );
    const row = container.querySelector(`[data-harness="${UNAVAILABLE_ID_PREFIX}Cursor"]`)!;
    fireEvent.click(row);
    expect(onSelect).not.toHaveBeenCalled();
    expect(row.querySelector('button, [tabindex]')).toBeNull();
  });

  it('says "not known" in the detail panel for everything the record does not hold', () => {
    function Chosen() {
      const { selectHarness } = useEngineMap();
      useEffect(() => selectHarness(`${UNAVAILABLE_ID_PREFIX}Cursor`), [selectHarness]);
      return <FleetInspector />;
    }
    const { container } = render(
      <EngineMapProvider>
        <Chosen />
      </EngineMapProvider>,
    );
    expect(container.querySelector('#fleet-insp-name')).toHaveTextContent(UNAVAILABLE_HARNESS_LABEL);
    for (const id of ['model', 'machine', 'context-value', 'workspace-mode', 'verifier']) {
      expect(container.querySelector(`#fleet-insp-${id}`), id).toHaveTextContent('not known');
    }
    expect(container.querySelector('#fleet-inspector-body > ul:last-of-type')).toHaveTextContent('not known');
    expect(container.querySelector('#fleet-inspector-body')).not.toHaveTextContent('—');
  });

  it('does not mention Cursor as a harness name in the table', () => {
    const harnesses = harnessRecords(['Cursor']).map((h) => resolveHarness(h.id, {}));
    render(<FleetTable harnesses={harnesses} selectedHarnessId="" onSelectHarness={() => {}} />);
    expect(screen.queryByText('Cursor')).toBeNull();
  });
});
