import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pressAction } from '../../../../../actions/namedActions';
import { fitSheet } from '../../../cameras/ContactSheet';
import { G13CamerasExample } from '../../../cameras/G13CamerasExample';
import { FRAMES, LANES } from '../../../cameras/samples';
import { G11ClippingExample } from '../../../clipping/G11ClippingExample';
import { G10WorkshopExample } from '../../G10WorkshopExample';
import { recordingLight, WorkshopProject } from '../../WorkshopProject';

const life = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const sourcesIn = (folder: string) =>
  readdirSync(join(life, folder))
    .filter((name) => /\.(tsx?|css)$/.test(name))
    .map((name) => join(life, folder, name));

const press = (name: string, arg?: string) => {
  let result: ReturnType<typeof pressAction> | undefined;
  act(() => {
    result = pressAction(name, arg);
  });
  return result!;
};

afterEach(() => cleanup());

describe('the recording light', () => {
  it('is on for every state in which a camera or microphone may be open', () => {
    expect(recordingLight('live', 'idle')).toEqual({ on: true, word: 'on · camera' });
    expect(recordingLight('frozen', 'idle').on).toBe(true);
    expect(recordingLight('off', 'holding')).toEqual({ on: true, word: 'on · microphone' });
    expect(recordingLight('live', 'holding').word).toBe('on · camera and microphone');
    for (const state of ['off', 'released', 'permission-denied', 'device-unavailable'] as const) {
      expect(recordingLight(state, 'idle'), state).toEqual({ on: false, word: 'off · nothing records' });
    }
    expect(recordingLight('arming', 'idle')).toEqual({ on: false, word: 'off · camera asked for' });
  });

  it('stands in the top line of Cameras in every read state', () => {
    for (const readState of ['local', 'empty', 'unavailable', 'denied'] as const) {
      const view = render(<G13CamerasExample readState={readState} />);
      const light = screen.getByTestId('g13-light');
      expect(light.closest('header'), readState).not.toBeNull();
      expect(light).toHaveTextContent('Recording light');
      expect(light).toHaveTextContent('off · nothing records');
      view.unmount();
    }
  });

  it('stands in the top line of Workshop, with a word, whatever the devices do', () => {
    for (const state of ['off', 'arming', 'live', 'frozen', 'released', 'permission-denied', 'device-unavailable'] as const) {
      const view = render(<WorkshopProject captureState={state} />);
      const light = screen.getByTestId('workshop-light');
      expect(light.closest('header'), state).not.toBeNull();
      expect(light).toHaveTextContent(recordingLight(state, 'idle').word);
      view.unmount();
    }
  });

  it('has no style that hides, fades, moves or blinks it, and its line stays when the bay scrolls', () => {
    const css = readFileSync(join(life, 'workshop/bay/Bay.module.css'), 'utf8');
    const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const top = rules.find((rule) => rule[1]!.trim().endsWith('.top'))![2]!;
    expect(top).toMatch(/position:\s*sticky/);
    expect(top).toMatch(/top:\s*0/);
    const light = rules.filter((rule) => /\.(light|lit|end)\b/.test(rule[1]!));
    expect(light.length).toBeGreaterThan(3);
    for (const rule of light) {
      expect(rule[2]).not.toMatch(/display:\s*none|visibility|opacity|clip|animation|transform|overflow|position/);
    }
  });
});

describe('the camera panel', () => {
  it('says LIVE only while the preview plays', () => {
    const videoRef = createRef<HTMLVideoElement>();
    render(<WorkshopProject captureState="live" videoRef={videoRef} />);
    const panel = screen.getByTestId('workshop-capture').closest('section:has([data-part="truth"])')!;
    const truth = () => panel.querySelector('[data-part="truth"]')!;
    expect(truth()).toHaveAttribute('data-state', 'unknown');
    expect(truth()).toHaveTextContent('the camera is open, but its picture is not moving');
    Object.defineProperty(videoRef.current!, 'readyState', { configurable: true, value: 4 });
    fireEvent(videoRef.current!, new Event('playing'));
    expect(truth()).toHaveAttribute('data-state', 'unknown');
    Object.defineProperty(videoRef.current!, 'paused', { configurable: true, value: false });
    fireEvent(videoRef.current!, new Event('playing'));
    expect(truth()).toHaveAttribute('data-state', 'live');
    expect(truth()).toHaveTextContent('the camera gives no time for its frames');
  });
});

describe('Clipping by keyboard', () => {
  const film = () => screen.getByTestId('g11-film');
  const point = (id: string) => screen.getByTestId(`g11-point-${id}`);

  it('moves the play position and sets both points with I and O', () => {
    render(<G11ClippingExample />);
    expect(film()).toHaveAttribute('role', 'slider');
    expect(film()).toHaveAttribute('aria-valuenow', '48');
    fireEvent.keyDown(film(), { key: 'ArrowLeft' });
    fireEvent.keyDown(film(), { key: 'ArrowLeft', shiftKey: true });
    expect(film()).toHaveAttribute('aria-valuenow', '42');
    fireEvent.keyDown(film(), { key: 'i' });
    expect(point('in')).toHaveTextContent('In · 00:42');
    expect(point('in')).toHaveTextContent('moved here, not saved');
    fireEvent.keyDown(film(), { key: 'PageUp' });
    fireEvent.keyDown(film(), { key: 'O' });
    expect(point('out')).toHaveTextContent('Out · 00:52');
    expect(point('out')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('g11-note')).toHaveTextContent('Nothing is saved');
    expect(localStorage.length).toBe(0);
  });

  it('refuses a clip that ends before it starts, and says why', () => {
    render(<G11ClippingExample />);
    fireEvent.keyDown(film(), { key: 'Home' });
    fireEvent.keyDown(film(), { key: 'o' });
    expect(point('out')).toHaveTextContent('Out · 01:48');
    expect(screen.getByTestId('g11-note')).toHaveTextContent('The out point has to be after the in point.');
  });

  it('leaves I and O alone with a modifier, while the key repeats, and in the draft', () => {
    render(<G11ClippingExample />);
    fireEvent.keyDown(film(), { key: 'i', metaKey: true });
    fireEvent.keyDown(film(), { key: 'i', ctrlKey: true });
    fireEvent.keyDown(film(), { key: 'i', repeat: true });
    expect(point('in')).toHaveTextContent('In · 00:12');
    fireEvent.click(screen.getByTestId('g11-open-draft'));
    fireEvent.keyDown(film(), { key: 'i' });
    fireEvent.click(screen.getByTestId('g11-back-draft'));
    expect(point('in')).toHaveTextContent('In · 00:12');
  });

  it('nudges a point with left and right, never past the other one, and puts both back', () => {
    render(<G11ClippingExample />);
    fireEvent.keyDown(point('in'), { key: 'ArrowRight' });
    fireEvent.keyDown(point('in'), { key: 'ArrowRight', shiftKey: true });
    expect(point('in')).toHaveTextContent('In · 00:18');
    for (let i = 0; i < 40; i += 1) fireEvent.keyDown(point('in'), { key: 'ArrowRight', shiftKey: true });
    expect(point('in')).toHaveTextContent('In · 01:47');
    fireEvent.click(screen.getByTestId('g11-reset'));
    expect(point('in')).toHaveTextContent('In · 00:12');
  });
});

describe('Cameras by keyboard', () => {
  it('reads the frame before and after with left and right', () => {
    render(<G13CamerasExample />);
    const row = screen.getByTestId('g13-row-front-entry');
    const before = screen.getByTestId('g13-frame').textContent;
    fireEvent.keyDown(row, { key: 'ArrowLeft' });
    expect(screen.getByTestId('g13-frame').textContent).not.toBe(before);
    fireEvent.keyDown(row, { key: 'ArrowRight' });
    expect(screen.getByTestId('g13-frame').textContent).toBe(before);
  });

  it('makes each frame from the readings of the waterfall, and keeps a gap a gap', () => {
    for (const [id, frames] of Object.entries(FRAMES)) {
      const highest = Math.max(...LANES[id]!.flatMap((lane) => lane.readings.map(({ value }) => value ?? 0)));
      expect(Math.max(...frames.map((frame) => frame.top?.value ?? 0))).toBe(highest);
    }
    expect(FRAMES['side-gate']!.some((frame) => frame.top === null)).toBe(true);
  });

  it('fits whole rows of frames, and the whole day when it can', () => {
    for (const [width, height] of [[880, 220], [600, 200], [2744, 382], [300, 60], [1200, 900]] as const) {
      const { columns, rows } = fitSheet(width, height, 48);
      expect(columns * rows).toBeLessThanOrEqual(48);
      if (height < 90) continue;
      const wide = (width - (columns - 1) * 8) / columns;
      expect(rows * (wide * (9 / 16) + 20) + (rows - 1) * 8, `${width}x${height}`).toBeLessThanOrEqual(height + 1);
    }
    expect(fitSheet(2744, 382, 48)).toEqual({ columns: 16, rows: 3 });
  });
});

describe('named actions of the bays', () => {
  it('do the same as the buttons, refuse with a reason, and leave with the screen', () => {
    const onClose = vi.fn();
    const cameras = render(<G13CamerasExample onClose={onClose} />);
    expect(press('cameras.choose', 'side-gate').ok).toBe(true);
    expect(screen.getByTestId('g13-selected')).toHaveTextContent('Side gate');
    expect(press('cameras.choose', 'attic')).toMatchObject({ ok: false });
    expect(press('cameras.showFrame', 'front-entry:3').ok).toBe(true);
    expect(screen.getByTestId('g13-selected')).toHaveTextContent('Front entry');
    expect(press('cameras.close').ok).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    cameras.unmount();
    expect(press('cameras.choose', 'side-gate').ok).toBe(false);

    const clipping = render(<G11ClippingExample />);
    expect(press('clipping.setIn').ok).toBe(true);
    expect(screen.getByTestId('g11-point-in')).toHaveTextContent('In · 00:48');
    expect(press('clipping.chooseCaption', '2')).toMatchObject({ ok: false });
    clipping.unmount();

    render(<G10WorkshopExample />);
    expect(press('workshop.choosePart', 'part-c2').ok).toBe(true);
    expect(screen.getByTestId('g14-part-part-c2')).toHaveAttribute('aria-current', 'true');
  });

  it('never open a camera or a microphone', () => {
    const onGoLive = vi.fn();
    const onHoldStart = vi.fn();
    render(<WorkshopProject onGoLive={onGoLive} onHoldStart={onHoldStart} />);
    for (const name of ['workshop.goLive', 'workshop.holdToTalk', 'workshop.hold']) {
      expect(press(name).ok, name).toBe(false);
    }
    expect(onGoLive).not.toHaveBeenCalled();
    expect(onHoldStart).not.toHaveBeenCalled();
  });
});

describe('hygiene of the three bays', () => {
  it('uses tokens only, no override flags, no planet and nothing fixed along the bottom', () => {
    const files = ['cameras', 'clipping', 'workshop', 'workshop/bay'].flatMap(sourcesIn);
    expect(files.length).toBeGreaterThan(25);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b(?!-)|\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(new RegExp('!' + 'important'));
      expect(text, file).not.toMatch(/from '[^']*(planet|PlanetAnchor|solar)/i);
      expect(text, file).not.toMatch(/position:\s*fixed;[^}]*\n\s*bottom:/);
    }
  });
});
