import { expand, pick } from './mesh';
import { regions, type BodyState, type RegionId } from './model';
import * as shader from './shaders';
import type { Three } from './three';

type Options = {
  data: BodyState;
  selected: RegionId;
  angle?: number;
  zoom?: number;
  onZoom?: (value: number) => void;
  reduced: boolean;
  onPick: (id: RegionId) => void;
  pin: (x: number, y: number) => void;
  onView: (angle: number) => void;
  ready: () => void;
  fail: () => void;
};

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const uniform = <T>(value: T) => ({ value });
export type BodyScene = ReturnType<typeof createBodyScene>;

export function createBodyScene(T: Three, canvas: HTMLCanvasElement, options: Options) {
  const context = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    powerPreference: 'low-power',
  });
  if (!context) throw new Error('WebGL2 unavailable');
  const renderer = new T.WebGLRenderer({ canvas, context });
  renderer.info.autoReset = false;
  renderer.setClearAlpha(0);
  const camera = new T.Camera();
  const room = new T.Scene(),
    blur = new T.Scene(),
    figure = new T.Scene();
  const sheet = new T.PlaneGeometry(2, 2);
  const main = new T.WebGLRenderTarget(1, 1);
  const small = new T.WebGLRenderTarget(1, 1, { depthBuffer: false });
  const css = getComputedStyle(canvas);
  // Reuse the same ramp endpoints for the key and the shader.
  const stops = [
    color('--hv-status-working'),
    color('--body-ember', [1, 138 / 255, 76 / 255]),
    color('--body-peak', [1, 208 / 255, 160 / 255]),
  ];
  canvas.closest('section')?.style.setProperty(
    '--body-scale',
    'linear-gradient(to right,' +
      stops
        .map(
          (v) =>
            '#' +
            v
              .map((channel) =>
                Math.round(channel * 255)
                  .toString(16)
                  .padStart(2, '0'),
              )
              .join(''),
        )
        .join(',') +
      ')',
  );
  function color(token: string, fallback?: number[]) {
    const s = css.getPropertyValue(token).trim();
    if (!s && fallback) return fallback;
    const value = parseInt(s.slice(1), 16);
    return [value >> 16, (value >> 8) & 255, value & 255].map((n) => n / 255);
  }
  const u = {
    ice: uniform(color('--hv-accent')),
    steel: uniform(color('--hv-status-working')),
    whiteHot: uniform(color('--apple-blue')),
    critical: uniform(color('--hv-status-offline')),
    ground: uniform(color('--bg-void')),
    // The two body-only emission stops are not part of the UI palette.
    ember: uniform(stops[1]!),
    peak: uniform(stops[2]!),
    samples: uniform(new Float32Array(25 * 4)),
    scale: uniform([1, 1]),
    turn: uniform([1, 0]),
    sway: uniform(0),
    breath: uniform(0),
    center: uniform(50),
    pulse: uniform(0),
    density: uniform(1),
    scanning: uniform(-100),
    size: uniform([1, 1]),
    texel: uniform([1, 1]),
    crop: uniform(1),
    body: uniform(main.texture),
    glow: uniform(small.texture),
    floorY: uniform(0.055),
    zoom: uniform(1),
  };
  const materials: { dispose(): void }[] = [];
  function add(
    scene: InstanceType<Three['Scene']>,
    geometry: InstanceType<Three['BufferGeometry']>,
    fragmentShader: string,
    order = 0,
    props = {},
  ) {
    const material = new T.ShaderMaterial({
      vertexShader: scene === figure ? shader.vertex : shader.quad,
      fragmentShader,
      uniforms: { ...u, rear: uniform(order === 0 ? 1 : 0) },
      ...props,
    });
    materials.push(material);
    const node = new T.Mesh(geometry, material);
    node.frustumCulled = false;
    node.renderOrder = order;
    scene.add(node);
    return node;
  }
  add(blur, sheet, shader.bloom);
  add(room, sheet, shader.composite);
  let geometry = new T.BufferGeometry();
  const layers = [
    add(figure, geometry, shader.surface, 0, { side: T.BackSide }),
    add(figure, geometry, 'void main(){gl_FragColor=vec4(0.);}', 1, { colorWrite: false }),
    add(figure, geometry, shader.surface, 2, {
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  ];
  let mesh: ReturnType<typeof expand> | undefined;
  let w = 1,
    h = 1,
    width = 1,
    height = 1,
    active = '',
    disposed = false,
    paused = true,
    reduced = options.reduced;
  let request: AbortController | undefined;
  let data = options.data,
    selected = options.selected,
    angle = options.angle ?? -18,
    zoom = options.zoom ?? 1;
  let frame = 0,
    time = 0,
    previous = 0,
    scanStart = -10;
  let drag: { id: number; start: number; angle: number; top: number; moved: boolean } | null = null;

  function paint() {
    regions.forEach((id, i) => {
      const { strain, injured } = data.regions[id];
      u.samples.value.set(
        [strain ?? 0, strain == null ? 1 : 0, injured ? 1 : 0, id === selected ? 1 : 0],
        4 * i,
      );
    });
  }
  paint();

  function invalidate() {
    if (!paused && !disposed && !frame && mesh) frame = requestAnimationFrame(draw);
  }
  async function detail() {
    const pixels = height * zoom;
    const level = pixels < 380 ? 'low' : pixels < 650 ? 'mid' : 'high';
    if (active === level) return;
    active = level;
    request?.abort();
    const controller = (request = new AbortController());
    try {
      const response = await fetch('/assets/body/' + level + '.bin', { signal: controller.signal });
      if (!response.ok) throw new Error('Body asset unavailable');
      const payload = await response.arrayBuffer();
      if (controller.signal.aborted) return;
      mesh = expand(payload);
      geometry.dispose();
      geometry = new T.BufferGeometry();
      const attr = (name: string, array: ArrayBufferView, count = 3, normalized = false) =>
        geometry.setAttribute(name, new T.BufferAttribute(array, count, normalized));
      attr('position', mesh.points);
      attr('normal', mesh.smooth);
      attr('corner', mesh.corners, 2);
      attr('joints', mesh.joints);
      attr('weights', mesh.weights, 3, true);
      geometry.setIndex(new T.BufferAttribute(mesh.indices, 1));
      layers.forEach((node) => {
        node.geometry = geometry;
      });
      invalidate();
    } catch {
      if (!controller.signal.aborted) options.fail();
    }
  }
  function project(x: number, y: number, z: number) {
    const ramp = (v: number) => {
      const a = clamp(v, 0, 1);
      return a * a * (3 - 2 * a);
    };
    const breath = u.breath.value;
    const ribs = ramp((y - 58) / 16) * (1 - ramp((y - 79) / 7));
    x = x * (1 + 0.007 * ribs * breath) + u.sway.value * ramp((y - 6) / 48);
    z *= 1 + 0.022 * ribs * breath;
    y += 0.14 * breath * ramp((y - 52) / 28);
    const [c, s] = u.turn.value;
    const px = h * 0.009 * zoom;
    return [w / 2 + (x * c! + z * s!) * px, h / 2 - (y - u.center.value) * px, z * c! - x * s!];
  }
  function draw(now: number) {
    frame = 0;
    if (paused || disposed || !mesh || context!.isContextLost()) return;
    if (!reduced && previous) time += Math.min(0.1, (now - previous) / 1000);
    previous = now;
    const rad = (angle * Math.PI) / 180;
    u.turn.value = [Math.cos(rad), Math.sin(rad)];
    u.breath.value = reduced ? 0 : Math.sin(time * 1.29);
    u.sway.value = reduced ? 0 : 0.49 * Math.sin(time * 0.41);
    u.pulse.value =
      !reduced && data.heart?.bpm
        ? Math.pow(Math.max(0, Math.cos((time * data.heart.bpm * Math.PI) / 30)), 14) * 0.68
        : 0;
    u.scanning.value = !reduced && time - scanStart < 1.6 ? 105 - 70 * (time - scanStart) : -100;
    const pin = mesh.pins[regions.indexOf(selected)]!;
    const center = clamp(pin[1]!, 50 / zoom, 100 - 50 / zoom);
    u.center.value = zoom > 1 ? center : 50;
    u.floorY.value = 0.5 - u.center.value * 0.009 * zoom;
    const at = project(pin[0]! * (Math.sin(rad) > 0.01 ? -1 : 1), pin[1]!, pin[2]!);
    options.pin(at[0]!, at[1]!);
    renderer.info.reset();
    renderer.setRenderTarget(main);
    renderer.render(figure, camera);
    renderer.setRenderTarget(small);
    renderer.render(blur, camera);
    renderer.setRenderTarget(null);
    renderer.render(room, camera);
    if (!canvas.dataset.draws) {
      canvas.dataset.draws = String(renderer.info.render.calls);
      options.ready();
    }
    if (canvas.dataset.triangles !== String(renderer.info.render.triangles))
      canvas.dataset.triangles = String(renderer.info.render.triangles);
    if (!reduced) invalidate();
  }
  function sizeTargets() {
    const crop = Math.min(width, Math.ceil(height * 0.51 * zoom));
    const sw = Math.ceil(crop / 4),
      sh = Math.ceil(height / 4);
    main.setSize(crop, height);
    small.setSize(sw, sh);
    u.crop.value = height / crop;
    u.texel.value = [1 / crop, 1 / height];
    u.size.value = [width, height];
    u.scale.value = [(0.018 * zoom * height) / crop, 0.018 * zoom];
    u.zoom.value = zoom;
    canvas.dataset.textureBytes = String(4 * (crop * height + sw * sh));
    canvas.dataset.depthPixels = String(crop * height);
    void detail();
    invalidate();
  }
  function resize(x: number, y: number, dpr: number) {
    w = Math.max(1, x);
    h = Math.max(1, y);
    const ratio = clamp(dpr, 1, 2);
    width = Math.round(w * ratio);
    height = Math.round(h * ratio);
    u.density.value = ratio * ratio * clamp(h / 760, 0.61, 1.45);
    renderer.setSize(width, height, false);
    sizeTargets();
  }
  function orient(degrees: number) {
    angle = degrees;
    options.onView(((angle % 360) + 360) % 360);
    invalidate();
  }
  function scale(factor: number) {
    zoom = clamp(zoom * factor, 0.75, 2.4);
    options.onZoom?.(zoom);
    sizeTargets();
  }
  const events = new AbortController();
  const listener = { signal: events.signal };
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, start: e.clientX, angle, top: e.clientY, moved: false };
    },
    listener,
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const delta = e.clientX - drag.start;
      if (Math.hypot(delta, e.clientY - drag.top) > 4) drag.moved = true;
      if (drag.moved) orient(drag.angle + (delta * 180) / (h * 0.55));
    },
    listener,
  );
  canvas.addEventListener(
    'pointerup',
    (e) => {
      if (drag?.id !== e.pointerId) return;
      if (!drag.moved && mesh) {
        const bounds = canvas.getBoundingClientRect();
        const id = pick(mesh, project, e.clientX - bounds.left, e.clientY - bounds.top);
        if (id) options.onPick(id);
      }
      drag = null;
    },
    listener,
  );
  canvas.addEventListener(
    'lostpointercapture',
    () => {
      drag = null;
    },
    listener,
  );
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      scale(Math.exp(-e.deltaY * 0.001));
    },
    { ...listener, passive: false },
  );
  function pause() {
    paused = true;
    cancelAnimationFrame(frame);
    frame = previous = 0;
  }
  return {
    resize,
    orient,
    scale,
    select(id: RegionId) {
      selected = id;
      paint();
      invalidate();
    },
    update(next: BodyState) {
      if (
        JSON.stringify(next) !== JSON.stringify(data) &&
        !reduced &&
        next.source.state !== 'unknown'
      )
        scanStart = time;
      data = next;
      paint();
      invalidate();
    },
    setReducedMotion(on: boolean) {
      reduced = on;
      previous = 0;
      if (on) scanStart = -10;
      invalidate();
    },
    pause,
    resume() {
      paused = false;
      invalidate();
    },
    dispose() {
      disposed = true;
      pause();
      request?.abort();
      events.abort();
      for (const item of [geometry, sheet, ...materials, main, small, renderer]) item.dispose();
      if (!context.isContextLost()) renderer.forceContextLoss();
    },
  };
}
