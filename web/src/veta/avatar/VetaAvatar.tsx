import { useEffect, useRef, useState } from 'react';
import { destinations, modules, tick, title, unit, type AvatarProps } from './model';
import { createVetaScene, type Stats } from './scene';
import styles from './avatar.module.css';

const THREE_SPECIFIER = '/vendor/three.module.min.js';
type Scene = ReturnType<typeof createVetaScene>;

export function VetaMark({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      <path d="M5.1 2.75 A6 6 0 1 1 2.65 5.28" />
      {modules.map((m, i) => {
        const x = Math.cos(tick(i)),
          y = -Math.sin(tick(i));
        return <path key={m} d={`M${8 + x * 4.7} ${8 + y * 4.7}l${x * 2.8} ${y * 2.8}`} />;
      })}
    </svg>
  );
}

type Props = AvatarProps & { reducedMotion?: boolean; onRender?: (stats: Stats) => void };
const percent = (n?: number) =>
  n == null || !Number.isFinite(n) ? 'Unknown' : Math.round(unit(n) * 100) + '%';

export function VetaAvatar(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<Scene | null>(null);
  const live = useRef(props);
  const [mode, setMode] = useState<'loading' | 'ready' | 'lost' | 'fallback'>('loading');
  const [epoch, restart] = useState(0);
  useEffect(() => {
    live.current = props;
    scene.current?.update(props);
    scene.current?.setReducedMotion(
      props.reducedMotion ?? matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
  }, [props]);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const controller = new AbortController();
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false,
      lost = false;
    const visibility = () => {
      if (visible && !document.hidden && !lost) scene.current?.resume();
      else scene.current?.pause();
    };
    const resize = () =>
      scene.current?.resize(el.clientWidth, el.clientHeight, window.devicePixelRatio);
    const motion = () =>
      scene.current?.setReducedMotion(live.current.reducedMotion ?? media.matches);
    const lose = (event: Event) => {
      event.preventDefault();
      lost = true;
      scene.current?.pause();
      setMode('lost');
    };
    const restore = () => restart((n) => n + 1);
    const intersection = new IntersectionObserver(([entry]) => {
      visible = !!entry?.isIntersecting;
      visibility();
    });
    const observer = new ResizeObserver(resize);
    intersection.observe(el);
    observer.observe(el);
    el.addEventListener('webglcontextlost', lose);
    el.addEventListener('webglcontextrestored', restore);
    media.addEventListener('change', motion);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('resize', resize);
    async function mount(node: HTMLCanvasElement) {
      if (!node.getContext('webgl2')) throw new Error('WebGL2 unavailable');
      const [three, binary] = await Promise.all([
        import(/* @vite-ignore */ THREE_SPECIFIER),
        fetch('/assets/veta/portrait.bin', { signal: controller.signal }).then((r) => {
          if (!r.ok) throw new Error('Portrait unavailable');
          return r.arrayBuffer();
        }),
      ]);
      if (controller.signal.aborted || lost) return;
      let first = true;
      scene.current = createVetaScene(three, node, {
        initial: live.current,
        binary,
        onRender(stats) {
          if (first) {
            first = false;
            setMode('ready');
          }
          live.current.onRender?.(stats);
        },
      });
      motion();
      resize();
      visibility();
    }
    mount(el).catch(() => {
      if (!controller.signal.aborted && !lost) setMode('fallback');
    });
    return () => {
      controller.abort();
      intersection.disconnect();
      observer.disconnect();
      el.removeEventListener('webglcontextlost', lose);
      el.removeEventListener('webglcontextrestored', restore);
      media.removeEventListener('change', motion);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('resize', resize);
      scene.current?.dispose();
      scene.current = null;
    };
  }, [epoch]);
  const { state, label = 'Veta', level, visemes, toolCalls } = props;
  const active = props.modules?.map(title).join(', ') ?? 'Unknown';
  const paths = destinations(props);
  return (
    <figure className={styles.avatar} aria-label={label} data-mode={mode}>
      <canvas ref={canvas} aria-hidden="true" />
      <figcaption>
        <span role="status">
          <span aria-hidden="true">
            {state === 'alert' ? '▲' : state === 'offline' ? '○' : '●'}
          </span>{' '}
          {label} · {title(state)}
        </span>
        <div
          className={mode === 'ready' ? styles.hidden : styles.fallback}
          tabIndex={0}
          role="group"
          aria-label="Avatar details"
        >
          {mode !== 'ready' && (
            <div>
              {mode === 'loading'
                ? 'Loading portrait'
                : mode === 'lost'
                  ? 'Graphics paused'
                  : 'Text view'}
            </div>
          )}
          <dl>
            <dt>Reading</dt>
            <dd>{active || 'None'}</dd>
            <dt>Tool calls</dt>
            <dd>{toolCalls ?? 'Unknown'}</dd>
            {!!paths.length && (
              <>
                <dt>Streams</dt>
                <dd>
                  {modules
                    .filter((m) => paths.includes(m))
                    .map((m) => title(m) + ': ' + paths.filter((dest) => dest === m).length)
                    .join(', ')}
                </dd>
              </>
            )}
            <dt>Level</dt>
            <dd>{percent(level)}</dd>
            {state === 'speaking' && (
              <>
                <dt>Open / wide / round</dt>
                <dd>
                  {percent(visemes?.open ?? level)} / {percent(visemes?.wide)} /{' '}
                  {percent(visemes?.round)}
                </dd>
              </>
            )}
          </dl>
        </div>
      </figcaption>
    </figure>
  );
}
