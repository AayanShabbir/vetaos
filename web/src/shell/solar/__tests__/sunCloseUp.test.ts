import { describe, expect, it } from 'vitest';
import { resolveBackdropOwner, SOLAR_FOCUS } from '../../backdropArbiter';
import {
  SUN_CLOSEUP_FRAME,
  sunCameraGoal,
  sunCloseUpDistance,
  sunCloseUpFrame,
  SUN_RADIUS,
} from '../solarConfig';

function diskCoverage(width: number, height: number, step = 2): number {
  const { centreX, centreY, radius } = sunCloseUpFrame(width, height);
  let inside = 0;
  let total = 0;
  for (let y = step / 2; y < height; y += step) {
    for (let x = step / 2; x < width; x += step) {
      total += 1;
      if ((x - centreX) ** 2 + (y - centreY) ** 2 <= radius ** 2) inside += 1;
    }
  }
  return inside / total;
}

describe('Life solar focus mapping', () => {
  it('gives Life the Sun close-up and leaves the other stations without a solar view', () => {
    const owner = (domain: 'life' | 'school' | 'fitness' | 'money' | 'knowledge' | 'settings' | 'engine') =>
      resolveBackdropOwner({ domain, engineTab: 'overview', documentHidden: false, earthBackdrop: 'on' });
    expect(SOLAR_FOCUS).toBe('sun');
    expect(owner('life')).toBe('solar');
    for (const station of ['school', 'fitness', 'money', 'knowledge', 'settings', 'engine'] as const) {
      expect(owner(station)).toBe('none');
    }
  });
});

describe('Sun close-up camera goal', () => {
  it('frames a disk that covers at least 35% of a 1440x900 frame', () => {
    expect(diskCoverage(1440, 900)).toBeGreaterThanOrEqual(0.35);
  });

  it('clips the limb on the right and bottom edges and keeps the left 40% clear', () => {
    const frame = sunCloseUpFrame(1440, 900);
    // The limb is cut by the right and bottom edges (disk extends past them)...
    expect(frame.centreX + frame.radius).toBeGreaterThan(1440);
    expect(frame.centreY + frame.radius).toBeGreaterThan(900);
    // ...while the left and top of the disk stay inside the frame, so the limb is visible.
    expect(frame.centreX - frame.radius).toBeGreaterThan(0);
    expect(frame.centreY - frame.radius).toBeGreaterThanOrEqual(0);
    // Leftmost point of the disk stays right of the left 40% band.
    expect(frame.centreX - frame.radius).toBeGreaterThan(0.4 * 1440);
    // The limb crosses the right edge and the bottom edge inside the frame.
    const rightDy = Math.sqrt(frame.radius ** 2 - (1440 - frame.centreX) ** 2);
    expect(frame.centreY - rightDy).toBeGreaterThan(0);
    expect(frame.centreY - rightDy).toBeLessThan(900);
    const bottomDx = Math.sqrt(frame.radius ** 2 - (900 - frame.centreY) ** 2);
    expect(frame.centreX - bottomDx).toBeGreaterThan(0);
    expect(frame.centreX - bottomDx).toBeLessThan(1440);
  });

  it('places the camera close enough that the projected radius matches the frame', () => {
    const height = 900;
    const fov = 42;
    const d = sunCloseUpDistance(height, fov);
    expect(d).toBeGreaterThan(SUN_RADIUS);
    const focal = height / 2 / Math.tan((fov * Math.PI) / 360);
    const projectedRadius = (focal * SUN_RADIUS) / Math.sqrt(d * d - SUN_RADIUS * SUN_RADIUS);
    expect(projectedRadius).toBeCloseTo(sunCloseUpFrame(1440, height).radius, 0);
  });

  it('drifts the camera with time and freezes it under reduced motion', () => {
    const a = sunCameraGoal(1440, 900, 42, 0, false);
    const b = sunCameraGoal(1440, 900, 42, 4, false);
    expect(a.pos).not.toEqual(b.pos);

    const frozenA = sunCameraGoal(1440, 900, 42, 4, true);
    const frozenB = sunCameraGoal(1440, 900, 42, 8, true);
    expect(frozenA.pos).toEqual(frozenB.pos);

    // The lens shift puts the Sun centre at the composed, off-frame position.
    expect(a.viewOffset[0]).toBeCloseTo(1440 / 2 - SUN_CLOSEUP_FRAME.centreX * 1440, 5);
    expect(a.viewOffset[1]).toBeCloseTo(900 / 2 - SUN_CLOSEUP_FRAME.centreY * 900, 5);
  });
});
