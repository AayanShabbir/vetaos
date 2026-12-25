import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const roots = vi.hoisted(() => [] as { unmount: () => void }[]);

vi.mock('../../ProductionApp', () => ({ App: () => null }));
vi.mock('react-dom/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-dom/client')>();
  return {
    ...actual,
    createRoot: (...args: Parameters<typeof actual.createRoot>) => {
      const root = actual.createRoot(...args);
      roots.push(root);
      return root;
    },
  };
});

const cover = () => document.querySelector('[data-testid="cold-start"]');

async function boot(path: string, reply: () => Response) {
  window.history.replaceState(null, '', path);
  vi.stubGlobal('fetch', vi.fn(async () => reply()));
  const root = document.createElement('div');
  root.id = 'root';
  document.body.append(root);
  await act(async () => void (await import('../../main')));
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
});
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
  window.history.replaceState(null, '', '/');
  document.body.replaceChildren();
});

describe('the start of the app', () => {
  it('covers the app in full, is healthy when the bridge answers, and ends by itself', async () => {
    await boot('/life', () => Response.json({ status: 'ok' }));
    expect(cover()).toHaveAttribute('data-plan', 'full');
    await act(async () => void vi.advanceTimersByTime(2300));
    expect(cover()).toHaveTextContent('Systems online.');
    await act(async () => void vi.advanceTimersByTime(400));
    expect(cover()).toBeNull();
  });

  it('does not take a web page for an answer of the bridge', async () => {
    await boot('/life', () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } }));
    await act(async () => void vi.advanceTimersByTime(2300));
    expect(cover()).toHaveTextContent('Online with 2 faults.');
  });

  it('asks only this machine in the desktop app, and calls a refused read a fault', async () => {
    const read = vi.fn(async (): Promise<unknown> => ({ ok: false, reason: 'denied' }));
    vi.stubGlobal('vetaosDesktop', { store: { cache: { read } } });
    await boot('/life', () => Response.json({}));
    await act(async () => void vi.advanceTimersByTime(2300));
    expect(read).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
    expect(cover()).toHaveTextContent('Online with 1 fault.');
  });

  it('ends at the first key', async () => {
    await boot('/life', () => Response.json({}));
    fireEvent.keyDown(document.body, { key: 'x' });
    expect(cover()).toBeNull();
  });

  it.each(['/gallery', '/lab', '/lab/boot'])('leaves %s alone', async (path) => {
    await boot(path, () => Response.json({}));
    expect(cover()).toBeNull();
  });

  it('registers sound and motion for the command line', async () => {
    await boot('/life', () => Response.json({}));
    const { listActions } = await import('../../actions/namedActions');
    expect(listActions()).toEqual(expect.arrayContaining(['motion.set', 'sound.mute']));
  });
});
