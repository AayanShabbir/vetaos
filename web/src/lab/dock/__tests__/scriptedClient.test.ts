import { afterEach, describe, expect, it, vi } from 'vitest';
import type { VetaScreen } from '../../../shell/veta/client';
import { sceneAsk, scriptedClient } from '../scriptedClient';

const SCREEN: VetaScreen = { station: 'life', tab: 'today', label: 'Life', path: '/life' };

describe('the scripted client', () => {
  afterEach(() => vi.useRealTimers());

  it('leaves no abort listener behind after a pause', async () => {
    vi.useFakeTimers();
    const { signal } = new AbortController();
    const live = new Set<unknown>();
    const add = signal.addEventListener.bind(signal);
    const remove = signal.removeEventListener.bind(signal);
    signal.addEventListener = (type: string, listener: EventListener, options?: AddEventListenerOptions) => {
      live.add(listener);
      add(type, listener, options);
    };
    signal.removeEventListener = (type: string, listener: EventListener) => {
      live.delete(listener);
      remove(type, listener);
    };
    let most = 0;
    const play = (async () => {
      const answer = scriptedClient.ask(sceneAsk('long'), SCREEN, signal)[Symbol.asyncIterator]();
      while (!(await answer.next()).done) most = Math.max(most, live.size);
    })();
    await vi.runAllTimersAsync();
    await play;
    expect(most).toBe(0);
    expect(live.size).toBe(0);
  });
});
