import { useMemo, type KeyboardEvent, type PointerEvent } from 'react';
import { useBox } from '../workshop/bay/useBox';
import { hash, LENGTH, LEVELS, SHOTS, shotAt, type ShotKind } from './samples';
import { clock } from './time';
import styles from './FilmStrip.module.css';

export interface Mark {
  id: string;
  label: string;
  at: number;
}

const RULER = 24;
const HOLES = 12;
const EDGE = 20;
const CAPTIONS = 28;
const BAR = 3;

const TICKS = [5, 10, 15, 30, 60];
/** The widest a time such as 00:48 gets, with its padding. */
const TIME_WIDTH = 46;

/** A line of water or land across a frame: a few waves on top of each other, always the same for one seed. */
function ridge(width: number, y: number, swing: number, seed: number, phase: number): string {
  const steps = Math.max(8, Math.round(width / 5));
  let path = `M0 ${y.toFixed(1)}`;
  for (let step = 0; step <= steps; step += 1) {
    const x = step / steps;
    const lift =
      Math.sin(x * (5 + hash(seed, 1) * 6) + phase + hash(seed, 2) * 6) * 0.5 +
      Math.sin(x * (13 + hash(seed, 3) * 9) - phase * 1.7 + hash(seed, 4) * 6) * 0.3 +
      (hash(seed, step) - 0.5) * 0.4;
    path += `L${(x * width).toFixed(1)} ${(y - Math.max(-0.2, lift) * swing).toFixed(1)}`;
  }
  return path;
}

const HORIZON: Record<ShotKind, number> = {
  open: 0.36,
  headland: 0.46,
  pier: 0.5,
  close: 0.12,
  mast: 0.44,
  dunes: 0.3,
};

/** One drawn frame. Water is a stack of lines that get rougher towards the viewer. */
function frameLines(second: number, width: number, height: number) {
  const index = shotAt(second);
  const { kind, from } = SHOTS[index]!;
  const into = second - from;
  const horizon = HORIZON[kind] * height;
  const rows = kind === 'close' ? 7 : 9;
  const water: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    const depth = row / (rows - 1);
    const y = horizon + (height - horizon) * depth ** 1.5;
    const swing = (kind === 'dunes' ? 0.16 : kind === 'close' ? 0.2 : 0.11) * height * (0.12 + depth);
    water.push(`${ridge(width, y, swing, index * 31 + row, into * 0.35 + row)}V${height + 1}H0Z`);
  }
  let land = '';
  if (kind === 'headland') {
    const slide = into * 0.004 * width;
    land = `M${0.38 * width - slide} ${horizon}l${0.1 * width} ${-0.17 * height} ${0.08 * width} ${-0.05 * height} ${0.12 * width} ${-0.13 * height} ${0.14 * width} ${0.05 * height} ${0.4 * width} ${-0.03 * height}V${horizon}z`;
  } else if (kind === 'pier') {
    const top = horizon - 0.12 * height;
    land = `M0 ${top}h${0.78 * width}v${0.04 * height}H0z`;
    for (let post = 0; post < 7; post += 1) land += `M${(0.05 + post * 0.115) * width} ${top}V${horizon + 0.2 * height}`;
  } else if (kind === 'mast') {
    const x = (0.42 + into * 0.006) * width;
    land = `M${x} ${horizon}V${0.06 * height}M${x} ${0.1 * height}L${x + 0.17 * width} ${horizon - 0.05 * height}H${x}M${x - 0.1 * width} ${horizon - 0.03 * height}h${0.3 * width}l${-0.05 * width} ${0.09 * height}h${-0.2 * width}z`;
  }
  return { water, land };
}

function levelBars(width: number, height: number): readonly [string, string, string] {
  const paths: [string, string, string] = ['', '', ''];
  const bars = Math.max(1, Math.floor(width / BAR));
  const middle = height / 2;
  for (let bar = 0; bar < bars; bar += 1) {
    const from = Math.floor((bar / bars) * LEVELS.length);
    const to = Math.max(from + 1, Math.floor(((bar + 1) / bars) * LEVELS.length));
    let top = 0;
    for (let index = from; index < to; index += 1) top = Math.max(top, LEVELS[index]!);
    const half = Math.max(1, top * (middle - 2));
    const strength = top >= 0.62 ? 2 : top >= 0.3 ? 1 : 0;
    paths[strength] += `M${bar * BAR} ${(middle - half).toFixed(1)}h2v${(half * 2).toFixed(1)}h-2z`;
  }
  return paths;
}

/**
 * The hero: film over sound on one clock. The film's holes are one second apart. What is outside the in and
 * out points stays readable but dark. One slider holds the play position; the bay handles I and O.
 */
export function FilmStrip({
  points,
  chosenPoint,
  captions,
  chosenCaption,
  at,
  onMove,
}: {
  points: readonly [Mark, Mark];
  chosenPoint: string | null;
  captions: readonly Mark[];
  chosenCaption: string | null;
  at: number;
  onMove: (second: number) => void;
}) {
  const [ref, { width, height }] = useBox<HTMLDivElement>({ width: 1300, height: 300 });
  const x = (second: number) => (second / LENGTH) * width;
  const [start, end] = points;

  const free = height - RULER - CAPTIONS;
  const film = Math.round(Math.min(216, Math.max(112, free * 0.5)));
  const frameHigh = film - 2 * HOLES - EDGE;
  const filmTop = RULER;
  const soundTop = filmTop + film + 8;
  const soundHigh = Math.max(40, height - CAPTIONS - soundTop);
  const captionTop = soundTop + soundHigh;

  const count = Math.max(1, Math.round(width / (frameHigh * 1.5)));
  const frameWide = width / count;
  const frames = useMemo(
    () =>
      Array.from({ length: count }, (_, index) => {
        const second = ((index + 0.5) / count) * LENGTH;
        return {
          left: index * frameWide,
          from: (index / count) * LENGTH,
          ...frameLines(second, frameWide, frameHigh),
        };
      }),
    [count, frameWide, frameHigh],
  );
  const bars = useMemo(() => levelBars(width, soundHigh), [width, soundHigh]);
  const holes = useMemo(() => {
    const step = width / LENGTH;
    const wide = Math.max(3, Math.min(10, step * 0.5));
    let path = '';
    for (let second = 0; second < LENGTH; second += 1) {
      const left = ((second + 0.5) * step - wide / 2).toFixed(1);
      path += `M${left} 3h${wide.toFixed(1)}v6h-${wide.toFixed(1)}z`;
    }
    return path;
  }, [width]);

  const tick = TICKS.find((size) => (width / LENGTH) * size >= 64) ?? 60;
  const ticks = Array.from({ length: Math.floor(LENGTH / tick) + 1 }, (_, index) => index * tick);
  // The time at the playhead covers the ruler, so a ruler time it would cut in half steps aside.
  const tagFrom = x(at) > width - 60 ? x(at) - TIME_WIDTH : x(at);
  const covered = (second: number) => {
    const from = x(second) - (second === 0 ? 0 : x(second) > width - 24 ? TIME_WIDTH : TIME_WIDTH / 2);
    return from < tagFrom + TIME_WIDTH && from + TIME_WIDTH > tagFrom;
  };

  const move = (event: PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const second = Math.round(((event.clientX - box.left) / (box.width || 1)) * LENGTH);
    onMove(Math.min(LENGTH, Math.max(0, second)));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? 5 : 1;
    const to: Record<string, number> = {
      ArrowLeft: at - step,
      ArrowRight: at + step,
      ArrowDown: at - step,
      ArrowUp: at + step,
      PageDown: at - 10,
      PageUp: at + 10,
      Home: 0,
      End: LENGTH,
    };
    if (!Object.hasOwn(to, event.key)) return;
    event.preventDefault();
    onMove(Math.min(LENGTH, Math.max(0, to[event.key]!)));
  };

  const flag = (mark: Mark, side: 'start' | 'end', chosen: boolean) => (
    <span
      key={mark.id}
      className={styles.flag}
      data-side={side}
      data-chosen={chosen || undefined}
      style={{ left: x(mark.at), top: filmTop, height: soundTop + soundHigh - filmTop }}
    >
      <span>
        {side === 'start' ? '▸ ' : ''}
        {mark.label} {clock(mark.at)}
        {side === 'end' ? ' ◂' : ''}
      </span>
    </span>
  );

  return (
    <div
      ref={ref}
      className={styles.strip}
      role="slider"
      tabIndex={0}
      aria-label="Position in the example source"
      aria-valuemin={0}
      aria-valuemax={LENGTH}
      aria-valuenow={at}
      aria-valuetext={`${clock(at)} of ${clock(LENGTH)}, shot ${shotAt(at) + 1}, ${SHOTS[shotAt(at)]!.name}`}
      data-testid="g11-film"
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        move(event);
      }}
      onPointerMove={(event) => {
        if (event.buttons & 1) move(event);
      }}
    >
      <svg width={width} height={height} aria-hidden="true">
        <g className={styles.ruler}>
          {ticks.map((second) => (
            <path key={second} d={`M${Math.min(width - 0.5, x(second) + 0.5)} ${RULER - 6}v6`} />
          ))}
          <path d={`M0 ${RULER - 0.5}H${width}`} />
        </g>

        <g transform={`translate(0 ${filmTop})`}>
          <rect className={styles.base} width={width} height={film} />
          <path className={styles.holes} d={holes} />
          <path className={styles.holes} d={holes} transform={`translate(0 ${film - HOLES})`} />
          {frames.map((frame, index) => (
            <svg
              key={index}
              x={frame.left + 2}
              y={HOLES}
              width={Math.max(1, frameWide - 4)}
              height={frameHigh}
              className={styles.frame}
            >
              <rect width="100%" height="100%" />
              {frame.land ? <path className={styles.land} d={frame.land} /> : null}
              {frame.water.map((line, row) => (
                <path key={row} d={line} />
              ))}
            </svg>
          ))}
          {SHOTS.slice(1).map((shot) => (
            <path
              key={shot.from}
              className={styles.cut}
              d={`M${Math.round(x(shot.from)) + 0.5} ${film - HOLES - EDGE}v${EDGE}`}
            />
          ))}
        </g>

        <g transform={`translate(0 ${soundTop})`}>
          <path className={styles.middle} d={`M0 ${soundHigh / 2}H${width}`} />
          <path className={styles.quiet} d={bars[0]} />
          <path className={styles.mid} d={bars[1]} />
          <path className={styles.loud} d={bars[2]} />
        </g>

        <g className={styles.outside}>
          <rect y={filmTop} width={x(start.at)} height={soundTop + soundHigh - filmTop} />
          <rect
            x={x(end.at)}
            y={filmTop}
            width={Math.max(0, width - x(end.at))}
            height={soundTop + soundHigh - filmTop}
          />
        </g>
        <path
          className={styles.range}
          d={`M${x(start.at)} ${filmTop + 0.5}H${x(end.at)}M${x(start.at)} ${soundTop + soundHigh - 0.5}H${x(end.at)}`}
        />
      </svg>

      <div className={styles.words} aria-hidden="true">
        {ticks.filter((second) => !covered(second)).map((second) => (
          <span
            key={second}
            className={styles.time}
            data-side={second === 0 ? 'start' : x(second) > width - 24 ? 'end' : 'middle'}
            style={{ left: x(second) }}
          >
            {clock(second)}
          </span>
        ))}
        {SHOTS.map((shot, index) => {
          const wide = x((SHOTS[index + 1]?.from ?? LENGTH) - shot.from);
          return (
            <span
              key={shot.from}
              className={styles.shot}
              style={{ left: x(shot.from) + 6, top: filmTop + film - HOLES - EDGE + 2, maxWidth: wide - 12 }}
            >
              {index + 1} {shot.name}
            </span>
          );
        })}
        {captions.map((caption, index) => (
          <span
            key={caption.id}
            className={styles.caption}
            data-chosen={caption.id === chosenCaption || undefined}
            style={{
              left: x(caption.at),
              top: captionTop + 6,
              maxWidth: x((captions[index + 1]?.at ?? LENGTH) - caption.at) - 4,
            }}
          >
            {width < 760 ? caption.id : caption.label}
          </span>
        ))}
        {flag(start, 'start', chosenPoint === start.id)}
        {flag(end, 'end', chosenPoint === end.id)}
        <span className={styles.head} style={{ left: x(at), top: RULER - 8, height: captionTop - RULER + 8 }}>
          <span data-side={x(at) > width - 60 ? 'end' : 'start'}>{clock(at)}</span>
        </span>
      </div>
    </div>
  );
}
