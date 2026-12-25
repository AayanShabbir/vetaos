import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  closeLifeOverlay,
  LIFE_OVERLAY_NAMES,
  openLifeOverlay,
  useActiveLifeOverlay,
} from '../lifeOverlay';
import { G11ClippingExample } from './G11ClippingExample';
import bay from '../workshop/bay/Bay.module.css';

/** Life renders each second for its clock. This part has nothing to do with it and stays as it is. */
export const ClippingLifeMount = memo(function ClippingLifeMount() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const activeOverlay = useActiveLifeOverlay();
  const blockedBy =
    activeOverlay !== null && activeOverlay !== 'clipping'
      ? LIFE_OVERLAY_NAMES[activeOverlay]
      : null;
  const blocked = blockedBy !== null;
  const closeSurface = useCallback(() => {
    closeLifeOverlay('clipping');
    setOpen(false);
  }, []);

  useEffect(() => () => closeLifeOverlay('clipping'), []);

  useEffect(() => {
    if (!open) return;
    const surface = surfaceRef.current;
    const trigger = triggerRef.current;
    const isolated: Array<{ el: Element; inert: string | null; hidden: string | null }> = [];
    if (surface) {
      for (let node: Element | null = surface; node && node !== document.body; node = node.parentElement) {
        for (const sibling of Array.from(node.parentElement?.children ?? [])) {
          if (sibling === node) continue;
          isolated.push({
            el: sibling,
            inert: sibling.getAttribute('inert'),
            hidden: sibling.getAttribute('aria-hidden'),
          });
          sibling.setAttribute('inert', '');
          sibling.setAttribute('aria-hidden', 'true');
        }
      }
    }
    surface?.focus();

    const tabbables = () =>
      surface
        ? Array.from(
            surface.querySelectorAll<HTMLElement>(
              'button, [href], input, select, textarea, [tabindex]',
            ),
          ).filter((el) => el.tabIndex >= 0 && !el.hasAttribute('disabled'))
        : [];

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        closeSurface();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = tabbables();
      if (!surface || items.length === 0) {
        event.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      const outside = active === surface || !surface.contains(active);
      if (event.shiftKey ? active === first || outside : active === last || outside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (surface && !surface.contains(event.target as Node)) {
        surface.focus({ preventScroll: true });
      }
    };
    const onClick = (event: MouseEvent) => {
      if (surface && !surface.contains(event.target as Node)) {
        event.preventDefault();
        event.stopPropagation();
        surface.focus({ preventScroll: true });
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      document.removeEventListener('click', onClick, true);
      for (const { el, inert, hidden } of isolated) {
        if (inert === null) el.removeAttribute('inert');
        else el.setAttribute('inert', inert);
        if (hidden === null) el.removeAttribute('aria-hidden');
        else el.setAttribute('aria-hidden', hidden);
      }
      if (trigger?.isConnected) trigger.focus();
    };
  }, [open, closeSurface]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={bay.pin}
        data-testid="clipping-pinned-project"
        aria-expanded={open}
        disabled={blocked}
        title={blockedBy ? `${blockedBy} is open. Close it to open Clipping.` : undefined}
        onClick={() => {
          if (!openLifeOverlay('clipping')) return;
          setOpen(true);
        }}
      >
        <span className="sr-only">Pinned project</span>
        <span className={bay.pinName}>Clipping</span>
        <span className={bay.pinStatus}>
          {blockedBy ? `Unavailable · ${blockedBy} open` : 'Example · Read-only'}
        </span>
      </button>

      {open ? (
        <div
          ref={surfaceRef}
          tabIndex={-1}
          className={bay.surface}
          data-testid="clipping-surface"
          role="dialog"
          aria-modal="true"
          aria-label="Clipping"
        >
          <G11ClippingExample onClose={closeSurface} />
        </div>
      ) : null}
    </>
  );
});
