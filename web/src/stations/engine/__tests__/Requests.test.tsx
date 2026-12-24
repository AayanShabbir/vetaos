import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exampleRequestBridge } from '../approval/requestExample';
import { AskPane, formProblem, RequestPane, RequestQueue, useRequests } from '../approval/Requests';

function Screen({ id }: { id: string | null }) {
  const requests = useRequests();
  return (
    <>
      <RequestQueue requests={requests} selectedId={id} onPick={() => {}} onAsk={() => {}} />
      {id ? <RequestPane requests={requests} requestId={id} /> : <AskPane requests={requests} onCreated={() => {}} />}
    </>
  );
}

const good = {
  goal: 'Fix it',
  kind: 'change' as const,
  repo: 'vetaos',
  baseSha: 'a'.repeat(40),
  leadHarness: 'claude',
  harnesses: ['claude'],
  paths: ['engine/'],
  maxRuns: 4,
  maxMinutes: 60,
};

describe('request screen', () => {
  afterEach(() => {
    cleanup();
    delete window.vetaosDesktop;
  });

  it('refuses what the desktop bridge would refuse', () => {
    expect(formProblem(good)).toBeNull();
    for (const bad of [
      { goal: ' ' },
      { baseSha: 'main' },
      { paths: [] },
      { paths: ['/etc'] },
      { paths: ['a/../b'] },
      { maxRuns: 21 },
      { maxMinutes: 4 },
    ])
      expect(formProblem({ ...good, ...bad })).not.toBeNull();
  });

  it('in a browser shows sample requests and sends nothing', async () => {
    render(<Screen id="example-1" />);
    expect(await screen.findByTestId('request-row-example-2')).toHaveTextContent('Running');
    expect(await screen.findByTestId('request-approve')).toBeDisabled();
    expect(screen.getByTestId('request-stop-all')).toBeDisabled();
  });

  it('reads back a finished report', async () => {
    render(<Screen id="example-3" />);
    expect(await screen.findByText(/Sample report/)).toBeInTheDocument();
    expect(screen.queryByTestId('request-approve')).toBeNull();
    expect(screen.getAllByText('Unknown')).toHaveLength(3);
  });

  it('in the desktop app approves through the bridge and says what came back', async () => {
    const approve = vi.fn().mockResolvedValue({ state: 'declined' });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, approve } } as never;
    render(<Screen id="example-1" />);
    fireEvent.click(await screen.findByTestId('request-approve'));
    expect(approve).toHaveBeenCalledWith('example-1');
    expect(await screen.findByTestId('request-note')).toHaveTextContent('Cancelled. Nothing was changed.');
  });

  it('creates a draft only from a complete form', async () => {
    const create = vi.fn().mockResolvedValue({ state: 'accepted', request_id: 'new-1' });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, create } } as never;
    render(<Screen id={null} />);
    expect(screen.getByTestId('request-send')).toBeDisabled();
    fireEvent.change(screen.getByLabelText('What do you want?'), { target: { value: 'Fix it' } });
    fireEvent.change(screen.getByLabelText('Base commit'), { target: { value: 'b'.repeat(40) } });
    fireEvent.change(screen.getByLabelText('Files it may touch, one per line'), { target: { value: 'engine/\n' } });
    fireEvent.click(screen.getByTestId('request-send'));
    await vi.waitFor(() =>
      expect(create).toHaveBeenCalledWith({ ...good, baseSha: 'b'.repeat(40), harnesses: ['claude', 'codex'] }),
    );
  });
});
