import { useCallback, useEffect, useRef, useState } from 'react';
import {
  cancelOwnedLocalDraft,
  completeOwnedLocalDraft,
  deleteOwnedLocalDraft,
  reserveLocalDraft,
  writeOwnedLocalDraft,
} from '../../../desktop/bridge';
import { WorkshopLifeMount } from './WorkshopLifeMount';
import type {
  PushToTalkDraft,
  PushToTalkState,
  WorkshopCaptureState,
} from './types';

const ACCOUNT_ID = 'owner';
const DRAFT_WORKSPACE_ID = 'workshop';

type CaptureBridge = {
  arm?: (request: { kind: 'camera' | 'microphone' }) => Promise<unknown>;
  release?: () => Promise<unknown>;
};

function getCaptureBridge(): Required<CaptureBridge> | null {
  if (typeof window === 'undefined') return null;
  const desktop = (window as unknown as { vetaosDesktop?: { workshop?: { capture?: CaptureBridge } } })
    .vetaosDesktop;
  const capture = desktop?.workshop?.capture;
  if (!capture || typeof capture.arm !== 'function' || typeof capture.release !== 'function') {
    return null;
  }
  return capture as Required<CaptureBridge>;
}

function errorName(error: unknown): string {
  if (error && typeof error === 'object' && 'name' in error) {
    return String((error as { name?: unknown }).name ?? '');
  }
  return '';
}

function isPermissionDenied(error: unknown): boolean {
  const name = errorName(error);
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error ?? '');
  return /DENIED:|denied|permission/i.test(message);
}

function stopStream(stream: MediaStream | null) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Track already ended.
    }
  }
}

async function releaseBridge(capture: Required<CaptureBridge> | null): Promise<boolean> {
  if (!capture) return true;
  try {
    await capture.release();
    return true;
  } catch {
    // Release failed (sync throw or rejection); caller must not report a capture as saved.
    return false;
  }
}

function formatDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/** Native Workshop controller: explicit gesture arms, lifecycle/dispose always stops and releases. */
export function WorkshopLiveMount() {
  const [captureState, setCaptureState] = useState<WorkshopCaptureState>('off');
  const [pttState, setPttState] = useState<PushToTalkState>('idle');
  const [draft, setDraft] = useState<PushToTalkDraft | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const mountedRef = useRef(true);
  const captureStateRef = useRef<WorkshopCaptureState>('off');
  const pttStateRef = useRef<PushToTalkState>('idle');
  const draftRef = useRef<PushToTalkDraft | null>(null);
  const captureStreamRef = useRef<MediaStream | null>(null);
  const pttStreamRef = useRef<MediaStream | null>(null);
  const captureTokenRef = useRef(0);
  const pttTokenRef = useRef(0);
  const pttHoldingRef = useRef(false);
  const pttAcquiredRef = useRef(false);
  const pttHoldStartRef = useRef(0);
  const pendingDraftOwnerRef = useRef<string | null>(null);

  const updateCaptureState = useCallback((next: WorkshopCaptureState) => {
    captureStateRef.current = next;
    setCaptureState(next);
  }, []);

  const updatePttState = useCallback((next: PushToTalkState) => {
    pttStateRef.current = next;
    setPttState(next);
  }, []);

  const updateDraft = useCallback((next: PushToTalkDraft | null) => {
    draftRef.current = next;
    setDraft(next);
  }, []);

  const cancelPendingDraft = useCallback(() => {
    const owner = pendingDraftOwnerRef.current;
    if (!owner) return;
    pendingDraftOwnerRef.current = null;
    void cancelOwnedLocalDraft(ACCOUNT_ID, owner);
  }, []);

  const stopCaptureTracks = useCallback(() => {
    captureTokenRef.current += 1;
    const stream = captureStreamRef.current;
    captureStreamRef.current = null;
    stopStream(stream);
    const video = videoRef.current;
    if (video) {
      try {
        video.srcObject = null;
      } catch {
        // Element already detached.
      }
    }
  }, []);

  const stopPttTracks = useCallback(() => {
    pttTokenRef.current += 1;
    pttHoldingRef.current = false;
    pttAcquiredRef.current = false;
    const stream = pttStreamRef.current;
    pttStreamRef.current = null;
    stopStream(stream);
  }, []);

  const stopAllForLifecycle = useCallback(() => {
    const hadCapture =
      captureStreamRef.current !== null ||
      captureStateRef.current === 'live' ||
      captureStateRef.current === 'arming' ||
      captureStateRef.current === 'frozen';
    const hadPtt =
      pttStreamRef.current !== null ||
      pttHoldingRef.current ||
      pttStateRef.current === 'holding';
    stopCaptureTracks();
    stopPttTracks();
    cancelPendingDraft();
    if (hadCapture || hadPtt) void releaseBridge(getCaptureBridge());
    if (hadCapture) updateCaptureState('off');
    if (hadPtt) updatePttState('idle');
  }, [stopCaptureTracks, stopPttTracks, cancelPendingDraft, updateCaptureState, updatePttState]);

  const goLive = useCallback(async () => {
    const capture = getCaptureBridge();
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!capture || !media || typeof media.getUserMedia !== 'function') return;
    const token = ++captureTokenRef.current;
    updateCaptureState('arming');
    try {
      await capture.arm({ kind: 'camera' });
    } catch (error) {
      if (captureTokenRef.current !== token) return;
      updateCaptureState(isPermissionDenied(error) ? 'permission-denied' : 'device-unavailable');
      return;
    }
    if (captureTokenRef.current !== token || !mountedRef.current) {
      return;
    }
    let stream: MediaStream;
    try {
      stream = await media.getUserMedia({ video: true, audio: false });
    } catch (error) {
      if (captureTokenRef.current !== token) return;
      void releaseBridge(capture);
      updateCaptureState(isPermissionDenied(error) ? 'permission-denied' : 'device-unavailable');
      return;
    }
    if (captureTokenRef.current !== token || !mountedRef.current) {
      stopStream(stream);
      return;
    }
    captureStreamRef.current = stream;
    updateCaptureState('live');
  }, [updateCaptureState]);

  const stopCapture = useCallback(() => {
    const hadCapture =
      captureStreamRef.current !== null ||
      captureStateRef.current === 'live' ||
      captureStateRef.current === 'arming' ||
      captureStateRef.current === 'frozen';
    stopCaptureTracks();
    if (hadCapture) {
      void releaseBridge(getCaptureBridge());
      updateCaptureState('released');
    }
  }, [stopCaptureTracks, updateCaptureState]);

  const stopForEscape = useCallback(() => {
    const hadCapture =
      captureStreamRef.current !== null ||
      captureStateRef.current === 'live' ||
      captureStateRef.current === 'arming' ||
      captureStateRef.current === 'frozen';
    const hadPtt =
      pttStreamRef.current !== null ||
      pttHoldingRef.current ||
      pttStateRef.current === 'holding';
    stopCaptureTracks();
    stopPttTracks();
    cancelPendingDraft();
    if (hadCapture || hadPtt) void releaseBridge(getCaptureBridge());
    if (hadCapture) updateCaptureState('released');
    if (hadPtt) updatePttState('idle');
  }, [stopCaptureTracks, stopPttTracks, cancelPendingDraft, updateCaptureState, updatePttState]);

  const holdStart = useCallback(async () => {
    if (pttHoldingRef.current || pttStateRef.current === 'holding') return;
    if (pttStateRef.current === 'permission-denied' || pttStateRef.current === 'device-unavailable') {
      return;
    }
    const capture = getCaptureBridge();
    const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    if (!capture || !media || typeof media.getUserMedia !== 'function') return;
    const token = ++pttTokenRef.current;
    pttHoldingRef.current = true;
    pttAcquiredRef.current = false;
    pttHoldStartRef.current = Date.now();
    updatePttState('holding');
    try {
      await capture.arm({ kind: 'microphone' });
    } catch (error) {
      if (pttTokenRef.current !== token) return;
      pttHoldingRef.current = false;
      updatePttState(isPermissionDenied(error) ? 'permission-denied' : 'device-unavailable');
      return;
    }
    if (pttTokenRef.current !== token || !pttHoldingRef.current || !mountedRef.current) {
      return;
    }
    let stream: MediaStream;
    try {
      stream = await media.getUserMedia({ audio: true, video: false });
    } catch (error) {
      if (pttTokenRef.current !== token) return;
      pttHoldingRef.current = false;
      void releaseBridge(capture);
      updatePttState(isPermissionDenied(error) ? 'permission-denied' : 'device-unavailable');
      return;
    }
    if (pttTokenRef.current !== token || !pttHoldingRef.current || !mountedRef.current) {
      stopStream(stream);
      return;
    }
    pttStreamRef.current = stream;
    pttAcquiredRef.current = true;
  }, [updatePttState]);

  const holdEnd = useCallback(async () => {
    if (!pttHoldingRef.current) return;
    pttHoldingRef.current = false;
    const token = ++pttTokenRef.current;
    const acquired = pttAcquiredRef.current;
    pttAcquiredRef.current = false;
    const stream = pttStreamRef.current;
    pttStreamRef.current = null;
    stopStream(stream);
    const released = await releaseBridge(getCaptureBridge());
    if (pttTokenRef.current !== token || !mountedRef.current) return;
    if (!acquired || !released) {
      updatePttState('idle');
      return;
    }
    const durationMs = Math.max(0, Date.now() - (pttHoldStartRef.current || Date.now()));
    const durationLabel = formatDuration(durationMs);
    const reservation = await reserveLocalDraft(ACCOUNT_ID);
    if (pttTokenRef.current !== token || !mountedRef.current || !reservation.ok) {
      if (reservation.ok) await cancelOwnedLocalDraft(ACCOUNT_ID, reservation.reservation);
      if (pttTokenRef.current === token && mountedRef.current) updatePttState('idle');
      return;
    }
    const owner = reservation.reservation;
    pendingDraftOwnerRef.current = owner;
    let written = false;
    try {
      const result = await writeOwnedLocalDraft(
        ACCOUNT_ID,
        {
          workspace_id: DRAFT_WORKSPACE_ID,
          title: `Push-to-talk recording · ${durationLabel}`,
          body: `Inert push-to-talk draft captured for ${durationLabel}. Local only: not uploaded, not transcribed and not sent.`,
        },
        owner,
      );
      written = result.ok;
    } catch {
      // Store write failed; keep no draft in the UI.
    }
    if (pendingDraftOwnerRef.current === owner) pendingDraftOwnerRef.current = null;
    const stale = pttTokenRef.current !== token || !mountedRef.current;
    if (stale || !written) {
      await cancelOwnedLocalDraft(ACCOUNT_ID, owner);
      if (pttTokenRef.current === token && mountedRef.current) updatePttState('idle');
      return;
    }
    updateDraft({
      id: owner,
      durationLabel,
      createdAtLabel: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
    });
    updatePttState('draft');
    // Commit point: write accepted and generation current; finalize this owner only.
    void completeOwnedLocalDraft(ACCOUNT_ID, owner);
  }, [updateDraft, updatePttState]);

  const discardDraft = useCallback(
    async (id: string) => {
      if (!draftRef.current || draftRef.current.id !== id) return;
      updateDraft(null);
      updatePttState('idle');
      try {
        await deleteOwnedLocalDraft(ACCOUNT_ID, id);
      } catch {
        // Store failure leaves no UI draft; the store keeps its last record.
      }
    },
    [updateDraft, updatePttState],
  );

  useEffect(() => {
    if (captureState !== 'live') return;
    const video = videoRef.current;
    const stream = captureStreamRef.current;
    if (!video || !stream) return;
    if (video.srcObject !== stream) {
      try {
        video.srcObject = stream;
      } catch {
        // Video element cannot attach in this environment.
      }
    }
    return () => {
      if (video.srcObject !== stream) return;
      try {
        video.srcObject = null;
      } catch {
        // Element already detached.
      }
    };
  }, [captureState]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      captureTokenRef.current += 1;
      pttTokenRef.current += 1;
      pttHoldingRef.current = false;
      const pendingOwner = pendingDraftOwnerRef.current;
      pendingDraftOwnerRef.current = null;
      if (pendingOwner) void cancelOwnedLocalDraft(ACCOUNT_ID, pendingOwner);
      const captureStream = captureStreamRef.current;
      captureStreamRef.current = null;
      stopStream(captureStream);
      const pttStream = pttStreamRef.current;
      pttStreamRef.current = null;
      stopStream(pttStream);
      void releaseBridge(getCaptureBridge());
    };
  }, []);

  useEffect(() => {
    const onStop = () => stopAllForLifecycle();
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { source?: string; event?: string } | null;
      if (data && data.source === 'vetaos-workshop-capture' && data.event === 'stop') onStop();
    };
    const onVisibility = () => {
      if (document.hidden) onStop();
    };
    window.addEventListener('vetaos:workshop-capture-stop', onStop);
    window.addEventListener('message', onMessage);
    window.addEventListener('pagehide', onStop);
    window.addEventListener('beforeunload', onStop);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('vetaos:workshop-capture-stop', onStop);
      window.removeEventListener('message', onMessage);
      window.removeEventListener('pagehide', onStop);
      window.removeEventListener('beforeunload', onStop);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [stopAllForLifecycle]);

  return (
    <WorkshopLifeMount
      captureState={captureState}
      pttState={pttState}
      draft={draft}
      videoRef={videoRef}
      onGoLive={() => {
        void goLive();
      }}
      onStop={stopCapture}
      onEscape={stopForEscape}
      onHoldStart={() => {
        void holdStart();
      }}
      onHoldEnd={() => {
        void holdEnd();
      }}
      onDraftDiscard={(id) => {
        void discardDraft(id);
      }}
      onClose={stopAllForLifecycle}
    />
  );
}
