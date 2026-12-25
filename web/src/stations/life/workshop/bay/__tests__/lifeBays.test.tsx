import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../../../../actions/namedActions';
import { fitSheet, pageOf } from '../../../cameras/ContactSheet';
import { G13CamerasExample } from '../../../cameras/G13CamerasExample';
import { FRAMES, highest, LANES } from '../../../cameras/samples';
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
    // The device can open before the state says so, so asking for it counts as open.
    expect(recordingLight('arming', 'idle')).toEqual({ on: true, word: 'on · camera opening' });
    for (const state of ['off', 'released', 'permission-denied', 'device-unavailable'] as const) {
      expect(recordingLight(state, 'idle'), state).toEqual({ on: false, word: 'off · nothing records' });
    }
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
  const truth = () =>
    screen
      .getByTestId('workshop-capture')
      .closest('section:has([data-part="truth"])')!
      .querySelector('[data-part="truth"]')!;
  const play = (video: HTMLVideoElement) => {
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 });
    fireEvent(video, new Event('playing'));
    expect(truth()).toHaveAttribute('data-state', 'unknown');
    Object.defineProperty(video, 'paused', { configurable: true, value: false });
    fireEvent(video, new Event('playing'));
  };

  it('says LIVE only while the preview plays', () => {
    const videoRef = createRef<HTMLVideoElement>();
    render(<WorkshopProject captureState="live" videoRef={videoRef} />);
    expect(truth()).toHaveAttribute('data-state', 'unknown');
    expect(truth()).toHaveTextContent('the camera is open, but its picture is not moving');
    play(videoRef.current!);
    expect(truth()).toHaveAttribute('data-state', 'live');
    expect(truth()).toHaveTextContent('the camera gives no time for its frames');
  });

  it.each([
    ['stalls while it waits for frames', 'waiting', 'readyState', 1, 4],
    ['stalls while nothing arrives', 'stalled', 'readyState', 1, 4],
    ['comes to its end', 'ended', 'ended', true, false],
  ] as const)('stops saying LIVE when the preview %s, and says it again when it plays', (_, event, key, broken, whole) => {
    const videoRef = createRef<HTMLVideoElement>();
    render(<WorkshopProject captureState="live" videoRef={videoRef} />);
    const video = videoRef.current!;
    play(video);
    expect(truth()).toHaveAttribute('data-state', 'live');
    Object.defineProperty(video, key, { configurable: true, value: broken });
    fireEvent(video, new Event(event));
    expect(video.paused).toBe(false);
    expect(truth()).toHaveAttribute('data-state', 'unknown');
    expect(truth()).toHaveTextContent('its picture is not moving');
    // The device may still be open, so the light stays on.
    expect(screen.getByTestId('workshop-light')).toHaveTextContent('on · camera');
    Object.defineProperty(video, key, { configurable: true, value: whole });
    fireEvent(video, new Event('playing'));
    expect(truth()).toHaveAttribute('data-state', 'live');
  });

  it('stops saying LIVE when the camera itself stops sending, though the video says nothing', () => {
    const videoRef = createRef<HTMLVideoElement>();
    render(<WorkshopProject captureState="live" videoRef={videoRef} />);
    const video = videoRef.current!;
    const track = Object.assign(new EventTarget(), { readyState: 'live', muted: false });
    Object.defineProperty(video, 'srcObject', { configurable: true, value: { getVideoTracks: () => [track] } });
    const tell = (name: string, change: Partial<typeof track>) =>
      act(() => {
        Object.assign(track, change);
        track.dispatchEvent(new Event(name));
      });
    play(video);
    expect(truth()).toHaveAttribute('data-state', 'live');
    tell('mute', { muted: true });
    expect(truth()).toHaveAttribute('data-state', 'unknown');
    tell('unmute', { muted: false });
    expect(truth()).toHaveAttribute('data-state', 'live');
    // As a browser leaves the video when its camera is pulled out: not paused, not ended, with its last picture.
    tell('ended', { readyState: 'ended' });
    expect([video.paused, video.ended, video.readyState]).toEqual([false, false, 4]);
    expect(truth()).toHaveAttribute('data-state', 'unknown');
    expect(screen.getByTestId('workshop-light')).toHaveTextContent('on · camera');
  });

  it('sees the preview when the caller holds it with a function', () => {
    let video: HTMLVideoElement | null = null;
    const hold = (element: HTMLVideoElement | null) => {
      video = element;
    };
    render(<WorkshopProject captureState="live" videoRef={hold} />);
    play(video!);
    expect(truth()).toHaveAttribute('data-state', 'live');
  });

  it('says how old a frozen picture is', () => {
    render(<WorkshopProject captureState="frozen" frozenSeconds={42} />);
    expect(truth()).toHaveAttribute('data-state', 'stale');
    expect(truth()).toHaveTextContent('42s');
    expect(truth()).not.toHaveTextContent('age not known');
  });

  it('says that the age is not known when nobody gives it, and keeps a given 0 a 0', () => {
    const { rerender } = render(<WorkshopProject captureState="frozen" />);
    expect(truth()).toHaveAttribute('data-state', 'stale');
    expect(truth()).toHaveTextContent('age not known');
    expect(truth()).not.toHaveTextContent(/\d+s/);
    rerender(<WorkshopProject captureState="frozen" frozenSeconds={Number.NaN} />);
    expect(truth()).toHaveTextContent('age not known');
    rerender(<WorkshopProject captureState="frozen" frozenSeconds={0} />);
    expect(truth()).toHaveTextContent('0s');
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

  it('never lets the time at the playhead cut a time of the ruler in half', () => {
    render(<G11ClippingExample />);
    const times = () => [...document.querySelectorAll('[class*="time"][data-side]')].map((time) => time.textContent);
    expect(times()).toContain('00:00');
    expect(times()).not.toContain(document.querySelector('[class*="head"] > [data-side]')?.textContent);
    expect(times()).not.toContain('00:50');
  });

  it('says why a blocked button did nothing, and forgets it when the next press works', () => {
    render(<G11ClippingExample />);
    fireEvent.keyDown(film(), { key: 'Home' });
    fireEvent.click(screen.getByTestId('g11-set-out'));
    expect(screen.getByTestId('g11-note')).toHaveTextContent('The out point has to be after the in point.');
    fireEvent.click(screen.getByTestId('g11-set-in'));
    expect(point('in')).toHaveTextContent('In · 00:00');
    expect(screen.getByTestId('g11-note')).not.toHaveTextContent('has to be');
    fireEvent.keyDown(film(), { key: 'o' });
    expect(screen.getByTestId('g11-note')).toHaveTextContent('has to be after');
    fireEvent.keyDown(point('in'), { key: 'ArrowRight' });
    expect(screen.getByTestId('g11-note')).not.toHaveTextContent('has to be');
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

  it('always draws the chosen frame, for both cameras and at both ends of the day', () => {
    render(<G13CamerasExample />);
    const drawn = () => [...document.querySelectorAll('button[data-chosen]')];
    const time = () => /· (\d\d:\d\d) ·/.exec(screen.getByTestId('g13-frame').textContent!)![1]!;
    const check = () => {
      expect(drawn()).toHaveLength(1);
      expect(drawn()[0]).toHaveTextContent(time());
    };
    check();
    const gate = screen.getByTestId('g13-row-side-gate');
    fireEvent.click(gate);
    expect(time()).toBe('07:00');
    check();
    fireEvent.keyDown(gate, { key: 'ArrowRight' });
    expect(time()).toBe('07:30');
    check();
    for (let i = 0; i < 48; i += 1) fireEvent.keyDown(gate, { key: 'ArrowLeft' });
    expect(time()).toBe('18:00');
    check();
    for (let i = 0; i < 60; i += 1) fireEvent.keyDown(gate, { key: 'ArrowRight' });
    expect(time()).toBe('17:30');
    check();
  });

  it('turns the sheet in whole pages from the newest frame back', () => {
    expect(pageOf(48, 12, 47)).toEqual({ start: 36, end: 48 });
    expect(pageOf(48, 12, 26)).toEqual({ start: 24, end: 36 });
    expect(pageOf(48, 48, 0)).toEqual({ start: 0, end: 48 });
    for (const size of [5, 6, 7, 12, 45, 48]) {
      for (let slot = 0; slot < 48; slot += 1) {
        const { start, end } = pageOf(48, size, slot);
        expect(slot >= start && slot < end && end - start === size, `${size}/${slot}`).toBe(true);
      }
    }
  });

  it('keeps a missing reading missing: nothing read is not a zero', () => {
    expect(highest([{ value: null }, { value: null }])).toBeNull();
    expect(highest([])).toBeNull();
    expect(highest([{ value: null }, { value: 0 }])).toBe(0);
    expect(highest([{ value: 3 }, { value: null }, { value: 8 }])).toBe(8);
  });

  it('makes each frame from the readings of the waterfall, and keeps a gap a gap', () => {
    for (const [id, frames] of Object.entries(FRAMES)) {
      const top = highest(LANES[id]!.flatMap((lane) => lane.readings));
      expect(Math.max(...frames.map((frame) => frame.top?.value ?? 0))).toBe(top);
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

  it('refuse while the example is withheld', () => {
    for (const readState of ['empty', 'unavailable', 'denied'] as const) {
      const cameras = render(<G13CamerasExample readState={readState} />);
      for (const [name, arg] of [['cameras.choose', 'side-gate'], ['cameras.showFrame', 'side-gate:3']] as const) {
        expect(press(name, arg), `${name} ${readState}`).toEqual({
          ok: false,
          reason: 'No example camera is shown in this state.',
        });
      }
      cameras.unmount();
      const workshop = render(<G10WorkshopExample readState={readState} />);
      expect(press('workshop.openFrame', 'frame-1402')).toEqual({
        ok: false,
        reason: 'No saved frame is shown in this state.',
      });
      workshop.unmount();
    }
  });

  it('never open a camera or a microphone, whichever of them is pressed', () => {
    const open = { onGoLive: vi.fn(), onHoldStart: vi.fn() };
    const bays = [
      <WorkshopProject key="live" {...open} onClose={() => undefined} />,
      <G10WorkshopExample key="example" onOpenLive={() => undefined} onClose={() => undefined} />,
      <G13CamerasExample key="cameras" onClose={() => undefined} />,
      <G11ClippingExample key="clipping" onClose={() => undefined} />,
    ];
    const getUserMedia = vi.fn();
    const before = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    try {
      for (const bay of bays) {
        const view = render(bay);
        const names = listActions();
        expect(names.length).toBeGreaterThan(0);
        for (const name of names) for (const arg of ['', 'in', 'side-gate', 'camera', 'microphone']) press(name, arg);
        view.unmount();
      }
    } finally {
      if (before) Object.defineProperty(navigator, 'mediaDevices', before);
      else Reflect.deleteProperty(navigator, 'mediaDevices');
    }
    expect(open.onGoLive).not.toHaveBeenCalled();
    expect(open.onHoldStart).not.toHaveBeenCalled();
    expect(getUserMedia).not.toHaveBeenCalled();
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

  it('keeps devices, network, storage and raw markup out of every file but the one that captures', () => {
    const files = ['cameras', 'clipping', 'workshop', 'workshop/bay'].flatMap(sourcesIn);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/innerHTML|dangerouslySet|\beval\(|new Function|https?:\/\//);
      if (file.endsWith('WorkshopLiveMount.tsx')) continue;
      expect(text, file).not.toMatch(
        /getUserMedia|mediaDevices|MediaRecorder|vetaosDesktop|localStorage|sessionStorage|indexedDB|\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/,
      );
    }
  });
});
