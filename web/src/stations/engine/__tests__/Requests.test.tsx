import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pressAction } from '../../../actions/namedActions';
import { HOLD_MS } from '../approval/HoldButton';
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
      { paths: ['src//a.ts'] },
      { paths: ['./src/a.ts'] },
      { paths: ['a'.repeat(201)] },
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

  it('says Veta\u2019s three lines from the Engine\u2019s records, and none from samples', async () => {
    const sample = render(<Screen id={null} />);
    await screen.findByTestId('request-row-example-2');
    expect(screen.queryByTestId('veta-lines')).toBeNull();
    sample.unmount();
    window.vetaosDesktop = { dispatch: exampleRequestBridge } as never;
    render(<Screen id={null} />);
    const lines = await screen.findByTestId('veta-lines');
    expect(lines.querySelectorAll('p')).toHaveLength(3);
    expect(lines).toHaveTextContent('I have no earlier look to compare with. The Engine lists 3 requests.');
  });

  it('reads back a finished report', async () => {
    render(<Screen id="example-3" />);
    const claims = await screen.findByRole('list', { name: 'Claims and sources' });
    expect(claims).toHaveTextContent('a nightly dump is simpler to run.');
    expect(claims).toHaveTextContent('Source: Example source 2');
    expect(screen.queryByTestId('request-approve')).toBeNull();
    expect(screen.getAllByText('Unknown')).toHaveLength(3);
  });

  it('in the desktop app approves through the bridge and says what came back', async () => {
    const approve = vi.fn().mockResolvedValue({ state: 'declined' });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, approve } } as never;
    render(<Screen id="example-1" />);
    const button = await screen.findByTestId('request-approve');
    fireEvent.click(button);
    expect(approve).not.toHaveBeenCalled();
    vi.useFakeTimers();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => void vi.advanceTimersByTime(HOLD_MS));
    vi.useRealTimers();
    expect(approve).toHaveBeenCalledTimes(1);
    expect(approve).toHaveBeenCalledWith('example-1');
    expect(await screen.findByTestId('request-note')).toHaveTextContent('Cancelled. Nothing was changed.');
  });

  it('says which request it is and what comes out of it', async () => {
    render(<Screen id="example-3" />);
    expect(await screen.findByTestId('request-detail')).toHaveTextContent('example-3 · report');
  });

  it('stops everything only after the full hold', async () => {
    const stopAll = vi.fn().mockResolvedValue({ state: 'accepted' });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, stopAll } } as never;
    render(<Screen id={null} />);
    await screen.findByTestId('request-row-example-2');
    const button = screen.getByTestId('request-stop-all');
    fireEvent.click(button);
    act(() => expect(pressAction('approval.stopAll')).toEqual({ ok: true }));
    expect(stopAll).not.toHaveBeenCalled();
    expect(screen.getByText('Keep Stop all pressed for 0.8 s.')).toBeInTheDocument();
    vi.useFakeTimers();
    fireEvent.pointerDown(button, { button: 0 });
    act(() => void vi.advanceTimersByTime(HOLD_MS));
    vi.useRealTimers();
    await vi.waitFor(() => expect(stopAll).toHaveBeenCalledTimes(1));
  });

  it('is red for a stop only while something may run', async () => {
    window.vetaosDesktop = { dispatch: exampleRequestBridge } as never;
    const busy = render(<Screen id={null} />);
    await screen.findByTestId('request-row-example-2');
    expect(screen.getByTestId('request-stop-all')).toHaveAttribute('data-look', 'danger');
    busy.unmount();
    const list = vi.fn().mockResolvedValue({ state: 'live', fetched_at: new Date().toISOString(), requests: [], next: null });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, list } } as never;
    render(<Screen id={null} />);
    await vi.waitFor(() => expect(screen.getByTestId('request-stop-all')).toHaveAttribute('data-look', 'outline'));
  });

  it('offers Stop only while something can be stopped', async () => {
    render(<Screen id="example-1" />);
    await screen.findByTestId('request-approve');
    expect(screen.queryByTestId('request-stop')).toBeNull();
  });

  it('stops one run from its own step of the path', async () => {
    const stopBranch = vi.fn().mockResolvedValue({ state: 'accepted' });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, stopBranch } } as never;
    render(<Screen id="example-2" />);
    const path = await screen.findByRole('region', { name: 'The way of this request' });
    expect(path).toHaveTextContent('2 of 4 runs used, 2 left');
    const step = [...path.querySelectorAll('li')].find((item) => item.textContent?.includes('run-review'))!;
    fireEvent.click(step.querySelector('button')!);
    await vi.waitFor(() => expect(stopBranch).toHaveBeenCalledWith('run-review'));
  });

  it('says when a running request can no longer be watched', async () => {
    const watch = vi.fn().mockResolvedValue({ state: 'rejected', code: 'request_not_found' });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, watch } } as never;
    render(<Screen id="example-2" />);
    expect(await screen.findByText(/request not found/)).toBeInTheDocument();
  });

  it('reads the rows again when a watched run moves', async () => {
    const list = vi.fn(exampleRequestBridge.list);
    const watch = vi.fn().mockResolvedValue({ state: 'live', events: [], after: null, ended: true, fetched_at: new Date().toISOString() });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, list, watch } } as never;
    render(<Screen id="example-2" />);
    await vi.waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  });

  it('can read again after the Rig was away', async () => {
    const list = vi.fn().mockResolvedValueOnce({ state: 'unreachable' }).mockImplementation(exampleRequestBridge.list);
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, list } } as never;
    render(<Screen id={null} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Read again' }));
    expect(await screen.findByTestId('request-row-example-1')).toBeInTheDocument();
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
