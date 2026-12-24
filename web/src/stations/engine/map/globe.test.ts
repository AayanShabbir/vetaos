import { describe, expect, it } from 'vitest';
import { arcPath, blendView, cameraDistance, midpoint, orbitPoint, project, sunPosition, toLatLon, toVector } from './globe';

const frame = { width: 1440, height: 900, cx: 736, cy: 370, radius: 350 };
const SF = { lat: 37.77, lon: -122.42 };
const HANGZHOU = { lat: 30.27, lon: 120.16 };

describe('globe math', () => {
  it('round-trips a place', () => {
    const back = toLatLon(toVector(SF));
    expect(back.lat).toBeCloseTo(SF.lat);
    expect(back.lon).toBeCloseTo(SF.lon);
  });

  it('puts the viewed place at the planet center, north up and east to the right', () => {
    const center = project(toVector(SF), 0, SF, frame);
    expect(center).toMatchObject({ visible: true });
    expect(center.x).toBeCloseTo(frame.cx);
    expect(center.y).toBeCloseTo(frame.cy);
    expect(project(toVector({ ...SF, lon: SF.lon + 10 }), 0, SF, frame).x).toBeGreaterThan(frame.cx);
    expect(project(toVector({ ...SF, lat: SF.lat + 10 }), 0, SF, frame).y).toBeLessThan(frame.cy);
  });

  it('draws the edge of the planet at the asked radius', () => {
    const limb = Math.acos(1 / cameraDistance(frame)) * (180 / Math.PI);
    const edge = project(toVector({ lat: 0, lon: limb }), 0, { lat: 0, lon: 0 }, frame);
    expect(edge.x - frame.cx).toBeCloseTo(frame.radius, 0);
  });

  it('hides the far side', () => {
    expect(project(toVector({ lat: -SF.lat, lon: SF.lon + 180 }), 0, SF, frame).visible).toBe(false);
  });

  it('shows both ends of the San Francisco to Hangzhou line from their midpoint', () => {
    const view = midpoint(SF, HANGZHOU);
    expect(project(toVector(SF), 0, view, frame).visible).toBe(true);
    expect(project(toVector(HANGZHOU), 0, view, frame).visible).toBe(true);
    expect(arcPath(SF, HANGZHOU, view, frame).match(/M/g)).toHaveLength(1);
    expect(arcPath(SF, SF, view, frame)).toBe('');
  });

  it('keeps a line to a hidden place on the planet', () => {
    const points = [...arcPath(SF, HANGZHOU, SF, frame).matchAll(/[ML]([\d.-]+) ([\d.-]+)/g)];
    const reach = points.map(([, x, y]) => Math.hypot(Number(x) - frame.cx, Number(y) - frame.cy));
    expect(points.length).toBeGreaterThan(3);
    expect(Math.max(...reach)).toBeLessThanOrEqual(frame.radius + 1);
  });

  it('puts the Sun over the right place', () => {
    const june = sunPosition(new Date('2026-06-21T12:00:00Z'));
    expect(june.lat).toBeCloseTo(23.4, 0);
    expect(june.lon).toBeCloseTo(0);
    expect(sunPosition(new Date('2026-12-21T04:00:00Z')).lon).toBeCloseTo(120);
  });

  it('turns the short way across the date line', () => {
    expect(blendView({ lat: 0, lon: 170 }, { lat: 0, lon: -170 }, 0.5).lon).toBeCloseTo(180);
  });
});

describe('orbitPoint', () => {
  const at = { cx: 0, cy: 0, radius: 100 };

  it('hides a satellite only while the planet is in front of it', () => {
    expect(orbitPoint(Math.PI / 2, 1.2, 0.4, 0, at).visible).toBe(true);
    expect(orbitPoint(-Math.PI / 2, 1.2, 0.4, 0, at).visible).toBe(false);
    // Behind, but high enough to clear the edge of the planet.
    expect(orbitPoint(-Math.PI / 2, 1.2, 1.4, 0, at).visible).toBe(true);
  });

  it('keeps the ring at the asked height', () => {
    expect(orbitPoint(0, 1.4, 0.4, 0, at).x).toBeCloseTo(140);
  });
});
