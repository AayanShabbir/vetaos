import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAgents } from '../mapModel';
import { AllLinks, MachinesPanel } from './WideColumn';

const text = vi.hoisted(() => ({ mac: null as string | null }));
vi.mock('../../shared/useMacStatus', () => ({ useMacStatus: (wanted: boolean) => (wanted ? text.mac : null) }));

afterEach(() => {
  text.mac = null;
});

describe('the list of links', () => {
  it('says that no link is known instead of an empty table', () => {
    render(<AllLinks links={[]} nodes={new Map()} pickedLink={null} />);
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('No link is known, so there is nothing to list.')).toBeInTheDocument();
  });
});

describe('the machines panel', () => {
  it('names the one real reading in the sample as a reading', () => {
    text.mac = 'host · up 1d 2h · read 09:14';
    render(<MachinesPanel agents={buildAgents([])} tasks={[]} />);
    expect(screen.getByText('Read on this Mac').nextSibling).toHaveTextContent('read 09:14');
    // The other two are still what the sample says.
    expect(screen.getAllByText('Known')).toHaveLength(2);
  });
});
