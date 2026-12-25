import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NamedAction } from '../../../actions/namedActions';
import { Btn } from '../../../components/kit/kit';
import { closeLifeOverlay, LIFE_OVERLAY_NAMES, openLifeOverlay, useActiveLifeOverlay } from '../lifeOverlay';
import { G10WorkshopExample } from './G10WorkshopExample';
import { WorkshopProject } from './WorkshopProject';
import type { WorkshopCaptureState, WorkshopProjectProps } from './types';
import bay from './bay/Bay.module.css';
import { useActions } from './bay/useActions';

function statusLabel(state: WorkshopCaptureState): string {
  if (state === 'off') return 'Camera off';
  if (state === 'arming') return 'Arming';
  if (state === 'live') return 'Live';
  if (state === 'released') return 'Released';
  if (state === 'frozen') return 'Frozen';
  if (state === 'permission-denied') return 'Permission denied';
  return 'Device unavailable';
}

export function WorkshopLifeMount(props: WorkshopProjectProps = {}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<'example' | 'live'>('example');
  const triggerRef = useRef<HTMLButtonElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const { onClose } = props;
  const activeOverlay = useActiveLifeOverlay();
  const blockedBy =
    activeOverlay !== null && activeOverlay !== 'workshop'
      ? LIFE_OVERLAY_NAMES[activeOverlay]
      : null;
  const blocked = blockedBy !== null;
  const closeSurface = useCallback(() => {
    setView('example');
    setOpen(false);
    closeLifeOverlay('workshop');
    onClose?.();
  }, [onClose]);
  const captureState = props.captureState ?? 'off';
  const active = captureState === 'live' || captureState === 'arming' || captureState === 'frozen';
  const busy = active || props.pttState === 'holding';

  const exampleView = useMemo<NamedAction>(
    () => ({
      name: 'workshop.exampleView',
      label: () => 'Show the Workshop example',
      blocked: () =>
        busy
          ? 'A camera or microphone is open. Stop it first.'
          : open && view === 'live'
            ? null
            : 'The Workshop example is not behind another view now.',
      run: () => setView('example'),
    }),
    [busy, open, view],
  );
  useActions(useMemo(() => [exampleView], [exampleView]));

  useEffect(() => () => closeLifeOverlay('workshop'), []);

  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    surfaceRef.current?.focus();
    return () => trigger?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !active) closeSurface();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, active, closeSurface]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={bay.pin}
        data-testid="workshop-pinned-project"
        aria-expanded={open}
        disabled={blocked}
        title={blockedBy ? `${blockedBy} is open. Close it to open Workshop.` : undefined}
        onClick={() => {
          if (!openLifeOverlay('workshop')) return;
          if (!open) setView('example');
          setOpen(true);
        }}
      >
        <span className={bay.pinKind}>Pinned project</span>
        <span className={bay.pinName}>Workshop</span>
        <span className={bay.pinStatus}>
          {blockedBy ? `Unavailable · ${blockedBy} open` : statusLabel(captureState)}
        </span>
      </button>

      {open ? (
        <div
          ref={surfaceRef}
          tabIndex={-1}
          className={bay.surface}
          data-testid="workshop-surface"
          role="dialog"
          aria-modal="true"
          aria-label="Workshop"
        >
          {view === 'example' ? (
            <G10WorkshopExample
              onOpenLive={() => setView('live')}
              onClose={closeSurface}
            />
          ) : (
            <WorkshopProject
              {...props}
              onClose={closeSurface}
              viewSwitch={
                busy ? null : (
                  <Btn action={exampleView} data-testid="workshop-view-example">
                    Example view
                  </Btn>
                )
              }
            />
          )}
        </div>
      ) : null}
    </>
  );
}
