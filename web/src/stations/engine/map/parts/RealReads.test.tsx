import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RealReads } from './RealReads';

const now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * 60_000 - 5000).toISOString();
const state = vi.hoisted(() => ({
  ledger: { ledgerReadStatus: 'idle', ledgerResult: null as unknown },
  engine: { workspaceReadStatus: 'idle', liveWorkspaces: [], liveFetchedAt: null as string | null },
}));
vi.mock('../../../../ledger/ledgerStore', () => ({ useLedger: () => state.ledger }));
vi.mock('../../../../data/engineStore', () => ({ useEngine: () => state.engine }));

const ledgerAt = (status: 'live' | 'cached', at: string) => {
  state.ledger = { ledgerReadStatus: status, ledgerResult: { state: status, source: 'engine_ledger', fetched_at: at, runs: [] } };
};
const knowledgeAt = (status: string, at: string | null) => {
  state.engine = { workspaceReadStatus: status, liveWorkspaces: [], liveFetchedAt: at };
};
const panel = () => screen.getByRole('region', { name: 'Links of this window' });
const badge = () => panel().querySelector('header [data-part="truth"]')!;
const row = (name: string) => document.querySelector<HTMLElement>(`[data-read="${name}"]`)!;

beforeEach(() => {
  state.ledger = { ledgerReadStatus: 'idle', ledgerResult: null };
  knowledgeAt('idle', null);
});

/* The kit's mark before a word: ◆ is amber, broken but safe; ○ is the quiet one. ▲ is red and never here. */
describe('the links this window reads itself', () => {
  it('says how a read failed, in amber: no run and no data is in danger', () => {
    state.ledger = { ledgerReadStatus: 'denied', ledgerResult: null };
    knowledgeAt('unavailable', null);
    const { rerender } = render(<RealReads />);
    expect(within(row('Engine ledger')).getByText('Denied')).toHaveTextContent('◆Denied');
    expect(within(row('Knowledge API')).getByText('Down')).toHaveTextContent('◆Down');
    state.ledger = { ledgerReadStatus: 'loading', ledgerResult: null };
    knowledgeAt('idle', null);
    rerender(<RealReads />);
    expect(within(row('Engine ledger')).getByText('Checking')).toHaveTextContent('○Checking');
    expect(within(row('Knowledge API')).getByText('Not checked')).toHaveTextContent('○Not checked');
  });

  it('gives the panel the age of the oldest stale read', () => {
    ledgerAt('cached', ago(3));
    knowledgeAt('cached', ago(120));
    const { rerender } = render(<RealReads />);
    expect(badge()).toHaveTextContent(/^STALE2h/);
    ledgerAt('live', ago(0));
    rerender(<RealReads />);
    expect(badge()).toHaveTextContent(/^STALE2h/);
    knowledgeAt('live', ago(1));
    rerender(<RealReads />);
    expect(badge()).toHaveTextContent(/^LIVE1m/);
  });

  it('is not live when the store says live without a result', () => {
    state.ledger = { ledgerReadStatus: 'live', ledgerResult: null };
    render(<RealReads />);
    expect(within(row('Engine ledger')).queryByText('LIVE')).toBeNull();
    expect(within(row('Engine ledger')).getByText('UNKNOWN')).toBeInTheDocument();
  });

  it('breaks a line only when a read that worked fails, not while it reads again', () => {
    const line = () => row('Engine ledger').querySelector('svg')!;
    const { rerender } = render(<RealReads />);
    state.ledger = { ledgerReadStatus: 'unavailable', ledgerResult: null };
    rerender(<RealReads />);
    expect(line()).not.toHaveAttribute('data-broke');
    ledgerAt('live', ago(0));
    rerender(<RealReads />);
    state.ledger = { ledgerReadStatus: 'loading', ledgerResult: null };
    rerender(<RealReads />);
    expect(line()).not.toHaveAttribute('data-broke');
    state.ledger = { ledgerReadStatus: 'unavailable', ledgerResult: null };
    rerender(<RealReads />);
    expect(line()).toHaveAttribute('data-broke');
  });
});
