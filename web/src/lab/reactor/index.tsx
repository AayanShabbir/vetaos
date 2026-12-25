import { useEffect, useRef, useState } from 'react';
import { Btn, Meta, Segments } from '../../components/kit/kit';
import { Reactor, type ReactorHandle } from '../../stations/engine/reactor/Reactor';
import type { ReactorPulseKind } from '../../stations/engine/reactor/types';
import { fromStores, STATES } from './sample';
import styles from './ReactorLab.module.css';

type Name = keyof typeof STATES | 'stores';
const NAMES: { value: Name; label: string }[] = [
  { value: 'running', label: 'Running' },
  { value: 'idle', label: 'Idle' },
  { value: 'waiting', label: 'Needs you' },
  { value: 'failed', label: 'Failed' },
  { value: 'signed-out', label: 'Signed out' },
  { value: 'stale', label: 'Stale' },
  { value: 'unknown', label: 'Unknown' },
  { value: 'twelve', label: '12 tools' },
  { value: 'stores', label: 'Overview stores' },
];
const KINDS: { value: ReactorPulseKind; label: string }[] = [
  { value: 'event', label: 'Event' },
  { value: 'done', label: 'Done' },
  { value: 'waiting', label: 'Needs you' },
  { value: 'failed', label: 'Failed' },
];
/** Panels of the size `compact` is made for, and one that is as large as the page. */
const PANELS = [
  { value: 'full', label: 'Full' },
  { value: '560', label: '560' },
  { value: '360', label: '360' },
  { value: '240', label: '240' },
] as const;
type Size = (typeof PANELS)[number]['value'];
const noWebgl = () => Promise.reject(new Error('Switched off on this page'));
const query = new URLSearchParams(window.location.search);

/** The reactor, large, with a control for each state. All data here is a sample. */
export default function ReactorLab() {
  const [name, setName] = useState<Name>(
    () => NAMES.find((item) => item.value === query.get('state'))?.value ?? 'running',
  );
  const [reduced, setReduced] = useState(() => query.has('reduced'));
  const [events, setEvents] = useState(() => !query.has('quiet'));
  const [flat, setFlat] = useState(() => query.has('flat'));
  const [panel, setPanel] = useState<Size>(
    () => PANELS.find((item) => item.value === query.get('compact'))?.value ?? 'full',
  );
  const [opened, setOpened] = useState('None');
  const [cost, setCost] = useState('');
  const reactor = useRef<ReactorHandle>(null);
  const next = useRef(0);
  const [stores] = useState(fromStores);
  const state = name === 'stores' ? stores : STATES[name];

  // Sample events, at each tool's sample rate. In the app the pulses come from real events only.
  useEffect(() => {
    if (!events || state.source.state !== 'sample') return;
    const timers = state.tools
      .filter((tool) => tool.eventsPerSecond > 0)
      .map((tool) => {
        // A quarter of the rate: enough to judge the picture, and calm.
        const every = 4000 / tool.eventsPerSecond;
        return window.setInterval(
          () => reactor.current?.pulse(tool.id, 'event'),
          Math.max(220, every),
        );
      });
    return () => timers.forEach((timer) => window.clearInterval(timer));
  }, [events, state]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = reactor.current?.stats();
      setCost(
        now
          ? `${now.calls} draws · ${now.triangles.toLocaleString('en-US')} triangles · ${Math.round(now.textureBytes / 1e6)} MB textures`
          : 'No picture',
      );
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const send = (kind: ReactorPulseKind) => {
    // Only a tool that can have such an event sends it: the failed one fails, the waiting one asks.
    const cause = state.tools.filter((tool) => tool.state === kind);
    const from = cause.length ? cause : state.tools.filter((tool) => tool.active > 0);
    const tool = from[next.current % from.length];
    next.current += 1;
    if (tool) reactor.current?.pulse(tool.id, kind);
  };

  return (
    <main className={styles.lab} data-hud="on">
      <header className={styles.bar}>
        <h1>Reactor</h1>
        <Segments<Name> ariaLabel="State" value={name} onSelect={setName} options={NAMES} />
        <Segments<Size>
          ariaLabel="Compact panel"
          value={panel}
          onSelect={setPanel}
          options={PANELS}
        />
        <Btn
          aria-pressed={reduced}
          variant={reduced ? 'chosen' : 'outline'}
          onClick={() => setReduced((on) => !on)}
        >
          Reduced motion
        </Btn>
        <Btn
          aria-pressed={events}
          variant={events ? 'chosen' : 'outline'}
          onClick={() => setEvents((on) => !on)}
        >
          Sample events
        </Btn>
        <Btn
          aria-pressed={flat}
          variant={flat ? 'chosen' : 'outline'}
          onClick={() => setFlat((on) => !on)}
        >
          Without 3D
        </Btn>
        {KINDS.map(({ value, label }) => (
          <Btn key={value} variant="quiet" onClick={() => send(value)}>
            Send: {label}
          </Btn>
        ))}
        <Meta className={styles.cost}>
          SAMPLE data · Opened: {opened} · {cost}
        </Meta>
      </header>
      <Reactor
        key={flat ? 'flat' : 'solid'}
        ref={reactor}
        state={state}
        reduced={reduced}
        onSelect={setOpened}
        compact={panel !== 'full'}
        className={panel === 'full' ? '' : styles[`panel${panel}`]!}
        {...(flat ? { loadThree: noWebgl } : {})}
      />
    </main>
  );
}
