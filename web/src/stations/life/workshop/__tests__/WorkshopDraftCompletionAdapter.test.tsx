import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../../App';
import type { LocalDraft } from '../../../../desktop/bridge';
import { resetLifeSelection } from '../../lifeSelection';

type StoreService = {
  handleInvoke: (event: unknown, request: unknown) => Promise<unknown>;
};
type ServiceModule = {
  createLocalStoreService: (options: unknown) => StoreService;
};

function makeTrack(kind: 'video' | 'audio') {
  const track = {
    kind,
    readyState: 'live' as 'live' | 'ended',
    stop: vi.fn(() => {
      track.readyState = 'ended';
    }),
  };
  return track;
}

function makeStream(...tracks: ReturnType<typeof makeTrack>[]) {
  return {
    getTracks: () => tracks,
    getVideoTracks: () => tracks.filter((t) => t.kind === 'video'),
    getAudioTracks: () => tracks.filter((t) => t.kind === 'audio'),
  } as unknown as MediaStream;
}

async function installRealStore() {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const servicePath = path.resolve(testDir, '../../../../../../desktop/src/localStoreService.mjs');
  const mod = createRequire(import.meta.url)(servicePath) as ServiceModule;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-workshop-adapter-'));
  const trustedFrame = { url: 'http://127.0.0.1:59015/' };
  const service = mod.createLocalStoreService({
    userDataDir,
    trustedOrigin: 'http://127.0.0.1:59015',
    getTrustedFrame: () => trustedFrame,
    now: () => Date.parse('2026-12-15T12:00:00.000Z'),
  });
  const invoke = (request: Record<string, unknown>) => service.handleInvoke({ senderFrame: trustedFrame }, request);
  let completeCalls = 0;
  const arm = vi.fn(async () => ({ armed: true }));
  const release = vi.fn(async () => ({ released: true }));
  const getUserMedia = vi.fn(async (constraints: MediaStreamConstraints) =>
    makeStream(makeTrack(constraints.audio ? 'audio' : 'video')),
  );
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop = {
    listWorkspaces: vi.fn(async () => ({ state: 'unavailable' })),
    store: {
      cache: {
        read: (accountId: string) => invoke({ operation: 'cache.read', accountId }),
        write: (accountId: string, snapshot: unknown) =>
          invoke({ operation: 'cache.write', accountId, snapshot }),
      },
      draft: {
        read: (accountId: string) => invoke({ operation: 'draft.read', accountId }),
        reserve: (accountId: string) => invoke({ operation: 'draft.reserve', accountId }),
        write: (accountId: string, draft: LocalDraft) =>
          invoke({ operation: 'draft.write', accountId, draft }),
        writeOwned: (accountId: string, draft: LocalDraft, owner: string) =>
          invoke({ operation: 'draft.writeOwned', accountId, draft, owner }),
        complete: (accountId: string, owner: string) => {
          completeCalls += 1;
          return invoke({ operation: 'draft.complete', accountId, owner });
        },
        delete: (accountId: string) => invoke({ operation: 'draft.delete', accountId }),
        deleteOwned: (accountId: string, owner: string) =>
          invoke({ operation: 'draft.deleteOwned', accountId, owner }),
        cancel: (accountId: string, owner: string) =>
          invoke({ operation: 'draft.cancel', accountId, owner }),
      },
    },
    workshop: { capture: { arm, release } },
  };
  return {
    userDataDir,
    invoke,
    getUserMedia,
    completeCalls: () => completeCalls,
    rawRecord() {
      const file = path.join(userDataDir, 'vetaos-store', `${Buffer.from('owner', 'utf8').toString('hex')}.json`);
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    },
  };
}

const originalMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const tick = (ms = 40) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

function openLive() {
  fireEvent.click(screen.getByTestId('workshop-pinned-project'));
  fireEvent.click(screen.getByTestId('workshop-view-live'));
}

beforeEach(() => {
  localStorage.clear();
  resetLifeSelection();
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop;
  if (originalMediaDevices) Object.defineProperty(navigator, 'mediaDevices', originalMediaDevices);
  else delete (navigator as unknown as { mediaDevices?: unknown }).mediaDevices;
  vi.restoreAllMocks();
});

describe('Workshop renderer with real desktop store adapter', () => {
  it('twelve completed saves stay accepted, finalize history, and one discard restores the ordinary prior', async () => {
    const store = await installRealStore();
    try {
      const prior: LocalDraft = { workspace_id: 'notes', title: 'Prior', body: 'PRIOR-BODY' };
      await store.invoke({ operation: 'draft.write', accountId: 'owner', draft: prior });
      const view = render(
        <MemoryRouter initialEntries={['/?tab=life']}>
          <AppRoutes />
        </MemoryRouter>,
      );
      try {
        for (let i = 1; i <= 12; i += 1) {
          openLive();
          const pad = screen.getByRole('button', { name: /hold to talk/i });
          fireEvent.pointerDown(pad);
          await waitFor(() => expect(store.getUserMedia).toHaveBeenCalledTimes(i));
          await tick(20);
          fireEvent.pointerUp(pad);
          await screen.findByTestId('ptt-draft');
          await waitFor(() => expect(store.completeCalls()).toBe(i));
          await waitFor(() => expect(store.rawRecord().draft.history.length).toBe(0));
          expect(store.rawRecord().draft.draft.workspace_id).toBe('workshop');
          if (i < 12) {
            fireEvent.click(screen.getByRole('button', { name: 'Close Workshop' }));
            await tick(10);
          }
        }

        const beforeDiscard = await store.invoke({ operation: 'draft.read', accountId: 'owner' });
        expect(beforeDiscard).toMatchObject({ state: 'present', draft: { workspace_id: 'workshop' } });
        fireEvent.click(screen.getByRole('button', { name: 'Discard draft' }));
        await waitFor(async () => {
          const readback = await store.invoke({ operation: 'draft.read', accountId: 'owner' });
          expect(readback).toEqual({
            state: 'present',
            updatedAt: '2026-12-15T12:00:00.000Z',
            draft: prior,
          });
        });
      } finally {
        view.unmount();
      }
    } finally {
      fs.rmSync(store.userDataDir, { recursive: true, force: true });
    }
  });
});
