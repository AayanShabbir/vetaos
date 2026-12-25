import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Btn } from '../components/kit/kit';
import {
  names,
  percent,
  regions,
  viewOf,
  views,
  type BodyState,
  type RegionId,
  type View,
} from './model';
import { createBodyScene, type BodyScene } from './scene';
import type { Three } from './three';
import s from './body.module.css';

const vendor = '/vendor/three.module.min.js';
const fmt = new Intl.DateTimeFormat('en-GB', {
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'UTC',
});
const stamp = (at: string | null) =>
  at && Number.isFinite(Date.parse(at)) ? fmt.format(Date.parse(at)) + ' UTC' : 'Unknown';
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const thresholds = Array.from({ length: 101 }, (_, i) => i / 100);

function Ladder({
  label,
  value,
  usual,
}: {
  label: string;
  value: number | null;
  usual: BodyState['overall']['usual'];
}) {
  const right = label === 'Strain';
  const y = (n: number) => 100 * (1 - (0.64 * n + 0.36 * n * n));
  return (
    <section className={s.ladder} data-right={right} aria-label={label}>
      <div className={s.metric}>
        {label}
        <strong>
          {value == null ? (
            'Unknown'
          ) : (
            <>
              {Math.round(value * 100)}
              <small>%</small>
            </>
          )}
        </strong>
      </div>
      <div className={s.ruler} aria-hidden="true">
        {thresholds.map((t, i) => (
          <div
            key={i}
            className={s.tick}
            style={{ top: y(t) + '%', width: i % 10 === 0 ? 72 : i % 5 === 0 ? 56 : 40 }}
            data-on={value != null && t <= value}
          >
            {i % 20 === 0 && <span>{i}</span>}
          </div>
        ))}
        {usual && (
          <i
            className={s.range}
            style={{ top: y(usual[1]) + '%', height: y(usual[0]) - y(usual[1]) + '%' }}
          />
        )}
        {value != null && <i className={s.pointer} style={{ top: y(value) + '%' }} />}
      </div>
      <div className={s.usual}>
        Usual<span>{usual ? Math.round(usual[0] * 100) + '–' + percent(usual[1]) : 'Unknown'}</span>
      </div>
    </section>
  );
}

function Detail({ id, data }: { id: RegionId; data: BodyState }) {
  const item = data.regions[id];
  return (
    <>
      <div className={s.regionName}>
        {names[id]} {item.injured && <span className={s.danger}>! Injured</span>}
      </div>
      <dl className={s.facts}>
        <dt>Strain</dt>
        <dd>{percent(item.strain)}</dd>
        <dt>Recovery</dt>
        <dd>{percent(item.recovery)}</dd>
      </dl>
      <div className={s.trained}>Last trained</div>
      <time dateTime={item.lastTrained ?? undefined}>{stamp(item.lastTrained)}</time>
    </>
  );
}

function Heart({ heart, asOf }: { heart: NonNullable<BodyState['heart']>; asOf: string | null }) {
  const age = asOf ? Date.parse(asOf) - Date.parse(heart.at) : NaN;
  return (
    <div className={s.heart}>
      <svg
        width="24"
        height="22"
        viewBox="0 0 24 22"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        aria-hidden="true"
      >
        <path d="M12 19 3 10C-2 3 7-2 12 5 17-2 26 3 21 10Z" />
        <path d="M1 11H8L10 8 13 14 15 11H23" />
      </svg>
      <span>{heart.bpm} bpm</span>
      <small title={heart.at}>
        {age >= 0 ? Math.floor(age / 1000) + 's before snapshot' : 'Age unknown'}
      </small>
    </div>
  );
}

function IndexRail({
  start,
  data,
  selected,
  choose,
}: {
  start: 0 | 12;
  data: BodyState;
  selected: RegionId;
  choose: (id: RegionId) => void;
}) {
  return (
    <aside
      className={s.indexRail}
      data-right={start === 12}
      aria-label={start ? 'Trunk and legs' : 'Shoulders and arms'}
    >
      <div className={s.indexHead}>
        <span>{start ? 'Trunk & legs' : 'Upper body'}</span>
        {data.source.state.toUpperCase()}
      </div>
      <div className={s.indexRow}>
        <span>Muscle</span>
        <span>Strain</span>
        <span>Recovery</span>
      </div>
      {regions.slice(start, start + 12).map((id) => {
        const item = data.regions[id];
        return (
          <Btn
            key={id}
            className={s.indexRow}
            aria-pressed={selected === id}
            onClick={() => choose(id)}
          >
            <span>
              {item.injured && <span className={s.danger}>! </span>}
              {names[id]}
            </span>
            <span>{percent(item.strain)}</span>
            <span>{percent(item.recovery)}</span>
            {item.strain != null && <i style={{ width: item.strain * 100 + '%' }} />}
          </Btn>
        );
      })}
    </aside>
  );
}

export function BodyHologram({
  data,
  reduced,
  controls,
}: {
  data: BodyState;
  reduced?: boolean;
  controls?: ReactNode;
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'lost' | 'failed'>('loading');
  const [selected, setSelected] = useState<RegionId>('chest_upper');
  const [angle, setAngle] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const [attempt, retry] = useState(0);
  const [pref, setPref] = useState(
    () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
  );
  const still = reduced ?? pref;
  const mount = useRef<HTMLDivElement>(null);
  const label = useRef<HTMLDivElement>(null);
  const line = useRef<SVGPathElement>(null);
  const target = useRef<SVGGElement>(null);
  const scene = useRef<BodyScene | null>(null);
  const lastView = useRef(-18);
  const lastZoom = useRef(1);
  const initial = useRef({ data, selected, still });
  const fallback = status === 'failed' || status === 'lost';
  const tabular = table || fallback;
  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!media) return;
    function sync() {
      setPref(media.matches);
    }
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    initial.current = { data, selected, still };
    scene.current?.setReducedMotion(still);
    scene.current?.update(data);
    scene.current?.select(selected);
  }, [data, selected, still]);

  useEffect(() => {
    const slot = mount.current!;
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    slot.append(canvas);
    let gone = false,
      visible = false,
      w = 1,
      h = 1;
    const sync = () => {
      if (visible && !document.hidden) scene.current?.resume();
      else scene.current?.pause();
    };
    const intersection = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      sync();
    });
    const resize = () => {
      if (!slot.clientHeight || !slot.clientWidth) return;
      w = slot.clientWidth;
      h = slot.clientHeight;
      scene.current?.resize(w, h, window.devicePixelRatio);
    };
    const observer = new ResizeObserver(resize);
    const fail = () => {
      if (!gone) setStatus('failed');
    };
    const lost = (e: Event) => {
      e.preventDefault();
      scene.current?.pause();
      setStatus('lost');
    };
    const restore = () => {
      setStatus('loading');
      retry((n) => n + 1);
    };
    canvas.addEventListener('webglcontextlost', lost);
    canvas.addEventListener('webglcontextrestored', restore);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('resize', resize);
    observer.observe(slot);
    intersection.observe(slot);
    void import(/* @vite-ignore */ vendor)
      .then((three: Three) => {
        if (gone) return;
        const current = initial.current;
        scene.current = createBodyScene(three, canvas, {
          data: current.data,
          selected: current.selected,
          reduced: current.still,
          angle: lastView.current,
          zoom: lastZoom.current,
          onZoom(value) {
            lastZoom.current = value;
          },
          fail,
          ready: () => setStatus('ready'),
          onPick: setSelected,
          onView(degrees) {
            lastView.current = degrees;
            setAngle(degrees === 0 || degrees === 90 || degrees === 180 ? degrees : null);
            setSelected((id) => {
              const facing = viewOf(id);
              const side = Math.min(degrees, 360 - degrees);
              if (Math.abs(views[facing] - side) < 79) return id;
              return side > 120 ? 'traps_mid' : side < 60 ? 'chest_upper' : 'delt_side';
            });
          },
          pin(x, y) {
            if (!label.current || !line.current || !target.current) return;
            const end = Math.min(w - 344, w / 2 + h * 0.29);
            const y2 = clamp(y - 56, 40, h - 144);
            label.current.style.transform = 'translate(' + end + 'px,' + (y2 - 16) + 'px)';
            line.current.setAttribute(
              'd',
              'M' +
                x +
                ' ' +
                y +
                'H' +
                (end - 24 - Math.abs(y - y2)) +
                'L' +
                (end - 24) +
                ' ' +
                y2 +
                'H' +
                end,
            );
            target.current.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
          },
        });
        resize();
        sync();
      })
      .catch(fail);
    return () => {
      gone = true;
      observer.disconnect();
      intersection.disconnect();
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', lost);
      canvas.removeEventListener('webglcontextrestored', restore);
      scene.current?.dispose();
      scene.current = null;
      canvas.remove();
    };
  }, [attempt]);

  function choose(id: RegionId) {
    setSelected(id);
    scene.current?.orient(id === 'obliques' ? 42 : views[viewOf(id)]);
    if (!fallback) setTable(false);
    if (table && !fallback) requestAnimationFrame(() => mount.current?.parentElement?.focus());
  }
  function key(e: KeyboardEvent) {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === '[' || k === ']')
      choose(regions[(regions.indexOf(selected) + (k === '[' ? 23 : 1)) % 24]!);
    else if (k === 'f' || k === 's' || k === 'b')
      scene.current?.orient(k === 'f' ? 0 : k === 's' ? 90 : 180);
    else if (k === '+' || k === '=' || k === '-') scene.current?.scale(k === '-' ? 0.8 : 1.25);
    else if (k === 'escape') setTable(false);
    else return;
    e.preventDefault();
  }
  const { overall, source } = data;
  const injured = regions.filter((id) => data.regions[id].injured);
  return (
    <section className={s.deck} aria-label="Muscle load estimate" onKeyDown={key}>
      <header className={s.header}>
        <div className={s.identity}>
          <svg
            width="32"
            height="32"
            viewBox="0 0 32 32"
            stroke="currentColor"
            fill="none"
            aria-hidden="true"
          >
            <path d="M2 10V3H9M23 3H30V10M2 22V29H9M23 29H30V22" />
            <path d="M5 16H10L13 10L17 22L21 13L23 16H27" strokeWidth="2" />
          </svg>
          <h2>Training load</h2>
          <span className={s.estimate}>Muscle estimate</span>
          <span className={s.source} data-state={source.state}>
            {source.state === 'live' ? '● ' : '◇ '}
            {source.state.toUpperCase()}
          </span>
          {source.asOf && <time dateTime={source.asOf}>{stamp(source.asOf)}</time>}
        </div>
        {controls}
      </header>
      <div className={s.frame}>
        <div
          className={s.stage}
          hidden={tabular}
          tabIndex={0}
          role="group"
          aria-label="Rotate with F, S, B. Zoom with plus and minus. Step through muscles with brackets."
        >
          <div className={s.mount} ref={mount} />
          {status === 'loading' && (
            <div className={s.loading} role="status">
              Loading muscle map…
            </div>
          )}
          <Ladder label="Recovered" value={overall.recovered} usual={overall.usual} />
          <Ladder label="Strain" value={overall.strain} usual={overall.usual} />
          <IndexRail start={0} data={data} selected={selected} choose={choose} />
          <IndexRail start={12} data={data} selected={selected} choose={choose} />
          {data.heart && <Heart heart={data.heart} asOf={source.asOf} />}
          <svg className={s.leader} aria-hidden="true">
            <path ref={line} />
            <g ref={target}>
              <circle r="8" />
              <circle r="3" fill="currentColor" />
            </g>
          </svg>
          <div ref={label} className={s.tag} aria-live="polite">
            <Detail id={selected} data={data} />
          </div>
          <div className={s.legend}>
            <span>Strain</span>
            <div className={s.ramp} aria-hidden="true" />
            <div className={s.ends}>
              <span>0%</span>
              <span>100%</span>
            </div>
            <span>⠿ Unknown</span>
          </div>
        </div>
        {tabular && (
          <div className={s.readout}>
            {fallback && (
              <p role="status">
                {status === 'lost' ? 'Graphics context lost.' : '3D view unavailable.'} Showing
                muscle data.{' '}
                <Btn
                  onClick={() => {
                    setStatus('loading');
                    retry((n) => n + 1);
                  }}
                >
                  Retry 3D
                </Btn>
              </p>
            )}
            <p>
              Recovered {percent(overall.recovered)} · Strain {percent(overall.strain)} · Usual{' '}
              {overall.usual?.map(percent).join(' to ') ?? 'Unknown'}
            </p>
            {data.heart && <Heart heart={data.heart} asOf={source.asOf} />}
            <table>
              <caption>Muscle estimate · {source.state.toUpperCase()}</caption>
              <thead>
                <tr>
                  <th>Region</th>
                  <th>Strain</th>
                  <th>Recovery</th>
                  <th>Last trained</th>
                </tr>
              </thead>
              <tbody>
                {regions.map((id) => (
                  <tr key={id} aria-selected={selected === id}>
                    <th scope="row">
                      <Btn onClick={() => choose(id)}>{names[id]}</Btn>
                      {data.regions[id].injured && <span className={s.danger}> ! Injured</span>}
                    </th>
                    <td>{percent(data.regions[id].strain)}</td>
                    <td>{percent(data.regions[id].recovery)}</td>
                    <td>{stamp(data.regions[id].lastTrained)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className={s.note} role="status">
          {injured.length > 0 && (
            <span className={s.danger}>! Injured: {injured.map((id) => names[id]).join(', ')}</span>
          )}
          {source.reason}
        </div>
      </div>
      {!tabular && (
        <div className={s.compact}>
          <Detail id={selected} data={data} />
          {data.heart && <Heart heart={data.heart} asOf={source.asOf} />}
        </div>
      )}
      <div className={s.toolbar}>
        {!tabular && (
          <>
            <div className={s.buttons}>
              {(Object.keys(views) as View[]).map((view) => (
                <Btn
                  key={view}
                  aria-pressed={angle === views[view]}
                  onClick={() => scene.current?.orient(views[view])}
                >
                  <kbd>{view[0]}</kbd>
                  {view}
                </Btn>
              ))}
            </div>
            <div className={s.hint}>
              Drag to turn <span>·</span> Scroll to zoom <span>·</span> Click to inspect
            </div>
            <div className={s.buttons}>
              <Btn
                aria-label="Previous muscle"
                onClick={() => choose(regions[(regions.indexOf(selected) + 23) % 24]!)}
              >
                [
              </Btn>
              <span>Muscle {regions.indexOf(selected) + 1} / 24</span>
              <Btn
                aria-label="Next muscle"
                onClick={() => choose(regions[(regions.indexOf(selected) + 1) % 24]!)}
              >
                ]
              </Btn>
            </div>
          </>
        )}
        {!fallback && (
          <Btn aria-expanded={table} onClick={() => setTable(!table)}>
            {table ? 'Body view' : 'Region table'}
          </Btn>
        )}
      </div>
    </section>
  );
}
