import { useEffect, useState } from 'react';
import mapStyles from '../stations/engine/map/EngineMapView.module.css';
import earthStyles from './EarthStage.module.css';
import './earthInjected.css';
import { facingLon, lifePlanetFrame, pillText, projectPin } from './planetAnchor';
import styles from './PlanetAnchor.module.css';
import { curve } from './tetherCurve';

export const planetGlass = `${mapStyles.glass} ${mapStyles.island}`;
export const planetStripGlass = mapStyles.commBar;

export interface PinDetail {
  value: string;
  delta?: string;
  tone?: 'up' | 'down' | 'neutral';
  badge?: string;
}

export interface PlanetAnchorLayerProps {
  /** Station key. Element ids are `${prefix}-list|inspector|strip|tether-svg|anchor-layer`; rows carry `data-${prefix}-id` and `data-${prefix}-label`. */
  prefix: 'life' | 'school' | 'fitness' | 'money' | 'knowledge' | 'settings';
  selectedId: string;
  /** Pill text for tab anchors, keyed by tab id. */
  tabLabels: Record<string, string>;
  /** Optional human-readable label resolver independent of DOM presence. */
  resolveLabel?: (id: string) => string | undefined;
  /** Optional callout detail (price/%) and short-tether callout mode. */
  pinDetail?: PinDetail;
  /** Clamp projection diameter to the centre gap on compact viewports. */
  compactGapDiameter?: boolean;
}

/** The one pin and one tether for a planet station (SPEC §4.3). Moved from Life unchanged except for the prefix. */
export function PlanetAnchorLayer({
  prefix,
  selectedId,
  tabLabels,
  resolveLabel,
  pinDetail,
  compactGapDiameter = false,
}: PlanetAnchorLayerProps) {
  const [box, setBox] = useState<{
    x: number;
    y: number;
    calloutX: number;
    calloutY: number;
    hide: boolean;
    path: string;
  }>({
    x: 726,
    y: 374,
    calloutX: 774,
    calloutY: 326,
    hide: false,
    path: curve(726, 374, 368, 80),
  });

  useEffect(() => {
    let frame = 0;
    const tick = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const frameSize = lifePlanetFrame(vw, vh);
      const list = document.getElementById(`${prefix}-list`)?.getBoundingClientRect();
      const inspector = document.getElementById(`${prefix}-inspector`)?.getBoundingClientRect();
      const strip = document.getElementById(`${prefix}-strip`)?.getBoundingClientRect();
      const gapLeft = (list?.right ?? 368) + 10;
      const gapRight = (inspector?.left ?? vw - 356) - 10;
      const gapWidth = Math.max(140, gapRight - gapLeft);
      const effectiveDiameter =
        compactGapDiameter && (vw <= 1180 || vh <= 700)
          ? Math.min(frameSize.diameter, gapWidth * 0.88, (vh - 180) * 0.88)
          : frameSize.diameter;

      const yaw = window.__vetaSolar?.getAnchor?.();
      const facing = yaw ? facingLon(yaw.yaw, yaw.bearing, yaw.restYaw) : 0;
      const anchor = yaw?.anchor ?? { lat: 33, lon: 0 };
      let pin = projectPin(anchor, facing, frameSize.centreX, frameSize.centreY, effectiveDiameter);

      if (pinDetail) {
        const minY = 56;
        const caption =
          compactGapDiameter && (vw <= 1180 || vh <= 700)
            ? document.querySelector<HTMLElement>(`[id^="${prefix}-"][id$="-caption"]`)?.getBoundingClientRect()
            : undefined;
        const rawMaxY = Math.max(minY + 40, (strip?.top ?? vh - 44) - 36);
        const maxY = caption ? Math.max(minY + 24, Math.min(rawMaxY, caption.top - 14)) : rawMaxY;
        const clampedPinX = Math.max(gapLeft + 8, Math.min(gapRight - 8, pin.x));
        const clampedPinY = Math.max(minY + 12, Math.min(maxY, pin.y));
        const calloutW = 180;
        const calloutH = 44;
        const placeLeft = clampedPinX + 44 + calloutW > gapRight && clampedPinX - 44 - calloutW >= gapLeft;
        const rawCalloutX = placeLeft ? clampedPinX - 44 - calloutW : clampedPinX + 40;
        const rawCalloutY = clampedPinY - 46;
        const calloutX = Math.max(gapLeft, Math.min(gapRight - calloutW, rawCalloutX));
        const maxCalloutY = caption
          ? Math.max(minY, Math.min(maxY - calloutH, caption.top - calloutH - 8))
          : maxY - calloutH;
        const calloutY = Math.max(minY, Math.min(maxCalloutY, rawCalloutY));
        const tetherTargetX = placeLeft ? calloutX + calloutW : calloutX;
        const tetherTargetY = calloutY + calloutH * 0.5;
        setBox({
          x: clampedPinX,
          y: clampedPinY,
          calloutX,
          calloutY,
          hide: false,
          path: curve(clampedPinX, clampedPinY, tetherTargetX, tetherTargetY),
        });
      } else {
        const hits = (x: number, y: number) => {
          const rect = { left: x - 48, right: x + 48, top: y - 16, bottom: y + 16 };
          return [list, inspector, strip].some(
            (panel) => panel && rect.left < panel.right && rect.right > panel.left && rect.top < panel.bottom && rect.bottom > panel.top,
          );
        };
        let hide = false;
        if (hits(pin.x, pin.y)) {
          const dx = pin.x - frameSize.centreX;
          const dy = pin.y - frameSize.centreY;
          const len = Math.hypot(dx, dy) || 1;
          for (let step = 1; step <= 6 && hits(pin.x, pin.y); step += 1) {
            pin = { x: pin.x + (dx / len) * 8, y: pin.y + (dy / len) * 8 };
          }
          hide = hits(pin.x, pin.y);
        }
        // Tether runs from the inspector's left edge at its title (padding 8 + half a 20px line) to the pin.
        setBox({
          x: pin.x,
          y: pin.y,
          calloutX: pin.x,
          calloutY: pin.y,
          hide,
          path: curve(inspector?.left ?? pin.x, (inspector?.top ?? pin.y) + 18, pin.x, pin.y),
        });
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [prefix, selectedId, pinDetail, compactGapDiameter]);

  const row = typeof document !== 'undefined'
    ? document.querySelector<HTMLElement>(`[data-${prefix}-id="${CSS.escape(selectedId)}"]`)
    : null;
  const resolved = resolveLabel?.(selectedId);
  const text = pillText(
    row?.getAttribute(`data-${prefix}-label`) ?? resolved ?? '',
    tabLabels[selectedId] ?? '',
    resolved ?? selectedId,
  );

  return (
    <>
      <svg id={`${prefix}-tether-svg`} className={styles.tether} aria-hidden="true">
        {box ? (
          <>
            <path className={`${earthStyles.tetherPath} tetherPath`} d={box.path} />
          </>
        ) : null}
      </svg>
      <div id={`${prefix}-anchor-layer`} className={styles.anchorLayer}>
        {box && !box.hide ? (
          pinDetail ? (
            <>
              <span className={`earth-marker-dot ${styles.pinDot}`} style={{ left: box.x, top: box.y }} />
              <div
                className={`earth-marker-btn ${styles.callout}`}
                style={{ left: box.calloutX, top: box.calloutY }}
              >
                <span className={styles.calloutBadge}>{pinDetail.badge ?? text}</span>
                <span className={styles.calloutMetrics}>
                  <span className={`earth-marker-name ${styles.calloutTitle}`}>{text}</span>
                  <span className={styles.calloutRow}>
                    <span className={styles.calloutValue}>{pinDetail.value}</span>
                    {pinDetail.delta ? (
                      <span
                        className={`${styles.calloutDelta} ${
                          pinDetail.tone === 'up'
                            ? styles.calloutUp
                            : pinDetail.tone === 'down'
                              ? styles.calloutDown
                              : ''
                        }`}
                      >
                        {pinDetail.delta}
                      </span>
                    ) : null}
                  </span>
                </span>
              </div>
            </>
          ) : (
            <div className={`earth-marker-btn ${styles.pill}`} style={{ left: box.x, top: box.y }}>
              <span className="earth-marker-dot" />
              <span className="earth-marker-name">{text}</span>
            </div>
          )
        ) : null}
      </div>
    </>
  );
}
