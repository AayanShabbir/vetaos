import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pressAction } from '../../../actions/namedActions';
import { HOLD_MS } from '../approval/HoldButton';
import { EXAMPLE_REQUESTS, exampleRequestBridge } from '../approval/requestExample';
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

const holdFor = async (button: HTMLElement, ms = HOLD_MS) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  fireEvent.pointerDown(button, { button: 0 });
  await act(async () => void vi.advanceTimersByTime(ms));
  vi.useRealTimers();
  fireEvent.pointerUp(button, { button: 0 });
  await act(async () => {});
};

const ago = (seconds: number) => new Date(Date.now() - seconds * 1000).toISOString();
const draft = EXAMPLE_REQUESTS[0]!;
const answer = (request: object = draft, fetched_at = ago(0)) => ({ state: 'live', fetched_at, request });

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
    await holdFor(button);
    await vi.waitFor(() => expect(approve).toHaveBeenCalledTimes(1));
    expect(approve).toHaveBeenCalledWith('example-1', draft.digest);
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
    await holdFor(step.querySelector('button')!);
    await vi.waitFor(() => expect(stopBranch).toHaveBeenCalledWith('run-review'));
  });

  it('stops nothing by a short press or by name, and says what a hold would end', async () => {
    const stopBranch = vi.fn().mockResolvedValue({ state: 'accepted' });
    const stopRequest = vi.fn().mockResolvedValue({ state: 'accepted' });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, stopBranch, stopRequest } } as never;
    render(<Screen id="example-2" />);
    const path = await screen.findByRole('region', { name: 'The way of this request' });
    const lead = [...path.querySelectorAll('li')].find((item) => item.textContent?.includes('run-lead'))!;
    const branch = lead.querySelector('button')!;
    expect(branch).toHaveTextContent('Stop 2 runs');
    fireEvent.click(branch);
    expect(screen.getByText('Keep Stop pressed for 0.8 s to stop run-lead and run-review, which it started.')).toBeInTheDocument();
    const whole = screen.getByTestId('request-stop');
    fireEvent.click(whole);
    expect(screen.getByText('Keep Stop pressed for 0.8 s to stop example-2 and all its runs.')).toBeInTheDocument();
    act(() => {
      expect(pressAction('approval.stopBranch', 'run-lead')).toEqual({ ok: true });
      expect(pressAction('approval.stopRequest')).toEqual({ ok: true });
    });
    await holdFor(whole, HOLD_MS - 1);
    expect(stopBranch).not.toHaveBeenCalled();
    expect(stopRequest).not.toHaveBeenCalled();
    await holdFor(whole);
    await vi.waitFor(() => expect(stopRequest).toHaveBeenCalledWith('example-2'));
  });

  it('sends no approval when the request got another digest during the hold', async () => {
    const approve = vi.fn().mockResolvedValue({ state: 'accepted' });
    const read = vi.fn(async (): Promise<unknown> => answer());
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, read, approve } } as never;
    render(<Screen id="example-1" />);
    const button = await screen.findByTestId('request-approve');
    // The page has not heard of it yet: only the read just before sending can tell.
    read.mockImplementation(async () => answer({ ...draft, goal: 'Something else', digest: 'd'.repeat(64) }));
    await holdFor(button);
    expect(await screen.findByTestId('request-note')).toHaveTextContent('The request changed after you read it. Nothing was approved.');
    expect(approve).not.toHaveBeenCalled();
    expect(await screen.findByRole('alert')).toHaveTextContent('Locked: the request changed after you opened it.');
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent(draft.digest.slice(0, 7));

    fireEvent.click(screen.getByRole('button', { name: 'Judge ddddddd now' }));
    await holdFor(button);
    await vi.waitFor(() => expect(approve).toHaveBeenCalledWith('example-1', 'd'.repeat(64)));
  });

  it('approves nothing on an old copy, and can after it was read again', async () => {
    const approve = vi.fn().mockResolvedValue({ state: 'accepted' });
    const read = vi.fn(async (): Promise<unknown> => answer(draft, ago(61)));
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, read, approve } } as never;
    render(<Screen id="example-1" />);
    const button = await screen.findByTestId('request-approve');
    const detail = screen.getByTestId('request-detail');
    expect(detail).toHaveTextContent('STALE');
    expect(button).toBeDisabled();
    expect(detail).toHaveTextContent('No approval on an old copy.');
    expect(detail).not.toHaveTextContent('Keep Approve pressed');
    expect(pressAction('approval.approveRequest')).toMatchObject({ ok: false });
    await holdFor(button);

    read.mockImplementation(async () => answer());
    fireEvent.click(within(detail).getByRole('button', { name: 'Read again' }));
    await vi.waitFor(() => expect(button).toBeEnabled());
    // The read fails: what is shown is the copy from before.
    read.mockImplementation(async () => ({ state: 'unavailable' }));
    act(() => void pressAction('approval.readRequest'));
    await vi.waitFor(() => expect(detail).toHaveTextContent('The Engine is not available.'));
    expect(button).toBeDisabled();
    await holdFor(button);
    expect(approve).not.toHaveBeenCalled();
  });

  it('ends the approval, and a hold on it, when the read turns 30 seconds old on screen', async () => {
    const approve = vi.fn().mockResolvedValue({ state: 'accepted' });
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, read: async () => answer(), approve } } as never;
    vi.useFakeTimers();
    try {
      render(<Screen id="example-1" />);
      await act(async () => {});
      const button = screen.getByTestId('request-approve');
      await act(async () => void vi.advanceTimersByTime(29_500));
      expect(button).toBeEnabled();
      fireEvent.pointerDown(button, { button: 0 });
      await act(async () => void vi.advanceTimersByTime(HOLD_MS));
      expect(button).toBeDisabled();
      expect(screen.getByTestId('request-detail')).toHaveTextContent('This read is more than 30 s old.');
      expect(approve).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('is as old as the oldest page on screen, and shows a request once', async () => {
    const page = await exampleRequestBridge.list(null) as { requests: { request_id: string }[] };
    const [first, second, third] = page.requests;
    const list = vi.fn(async (before: string | null) =>
      before === null
        ? { ...page, requests: [first, second], next: 'example-2' }
        : { ...page, fetched_at: ago(630), requests: [second, third], next: null },
    );
    window.vetaosDesktop = { dispatch: { ...exampleRequestBridge, list } } as never;
    render(<Screen id={null} />);
    const panel = await screen.findByRole('region', { name: 'Requests' });
    await screen.findByTestId('request-row-example-1');
    expect(panel).toHaveTextContent('LIVE');
    fireEvent.click(screen.getByRole('button', { name: 'Older requests' }));
    await screen.findByTestId('request-row-example-3');
    expect(panel).toHaveTextContent('STALE');
    expect(panel).toHaveTextContent('10m');
    expect(panel).not.toHaveTextContent('LIVE');
    expect(screen.getAllByTestId('request-row-example-2')).toHaveLength(1);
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
