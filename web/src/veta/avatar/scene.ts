import {
  coiffure,
  destinations,
  modules,
  portrait,
  readPose,
  unit,
  type AvatarProps,
} from './model';
import * as shader from './shaders';

interface Resource {
  dispose(): void;
}
interface Geometry extends Resource {
  setAttribute(name: string, data: unknown): void;
  setIndex(indices: number[]): void;
  instanceCount: number;
}
interface Pass {
  add(mesh: object): void;
}
interface Target extends Resource {
  texture: unknown;
  setSize(w: number, h: number): void;
}
interface Three {
  Scene: new () => Pass;
  Camera: new () => object;
  Mesh: new (g: Geometry, m: Resource) => { frustumCulled: boolean; renderOrder: number };
  ShaderMaterial: new (parameters: object) => Resource;
  PlaneGeometry: new (w: number, h: number) => Geometry;
  InstancedBufferGeometry: new () => Geometry;
  BufferGeometry: new () => Geometry;
  Float32BufferAttribute: new (a: number[], size: number) => object;
  InstancedBufferAttribute: new (a: Float32Array, size: number) => { needsUpdate: boolean };
  WebGLRenderTarget: new (w: number, h: number, opts: object) => Target;
  Color: new (s: string) => { convertLinearToSRGB(): object };
  DoubleSide: number;
  WebGLRenderer: new (options: object) => Resource & {
    setSize(w: number, h: number, style: boolean): void;
    setRenderTarget(t: Target | null): void;
    render(s: Pass, c: object): void;
    info: { autoReset: boolean; reset(): void; render: { calls: number; triangles: number } };
  };
}
export interface Stats {
  calls: number;
  triangles: number;
  textureBytes: number;
}
export interface SceneOptions {
  binary: ArrayBuffer;
  initial: AvatarProps;
  reduced?: boolean;
  onRender?: (s: Stats) => void;
}
export function createVetaScene(three: Three, canvas: HTMLCanvasElement, options: SceneOptions) {
  const bits = portrait(options.binary);
  const hair = coiffure(bits.random);
  const renderer = new three.WebGLRenderer({
    canvas,
    alpha: false,
    antialias: false,
    powerPreference: 'low-power',
  });
  renderer.info.autoReset = false;
  const resources: Resource[] = [];
  function own<T extends Resource>(item: T): T {
    resources.push(item);
    return item;
  }
  const world = new three.Scene(),
    camera = new three.Camera();
  const surface = own(new three.WebGLRenderTarget(1, 1, { depthBuffer: true }));
  const glow = own(new three.WebGLRenderTarget(1, 1, { depthBuffer: false }));
  const css = getComputedStyle(canvas);
  const token = (name: string) => ({
    value: new three.Color(css.getPropertyValue(name).trim()).convertLinearToSRGB(),
  });
  let data = options.initial;
  const pose = readPose(data);
  let start = pose.slice(),
    target = pose.slice(),
    blend = 1;
  const u = {
    ground: token('--bg-void'),
    steel: token('--hv-status-working'),
    pearl: token('--hv-text-primary'),
    hot: token('--apple-blue'),
    danger: token('--apple-red'),
    edge: token('--border-hairline-strong'),
    ice: token('--hv-accent'),
    pose: { value: pose },
    clock: { value: 0 },
    blink: { value: 0 },
    gaze: { value: [0, 0] },
    extent: { value: [512, 416] },
    pixel: { value: 1 },
  };
  function layer(
    scene: Pass,
    geometry: Geometry,
    vertexShader: string,
    fragmentShader: string,
    order = 0,
    uniforms: object = u,
  ) {
    const material = own(
      new three.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms,
        depthTest: order > 0,
        depthWrite: order > 0,
        transparent: order === 3,
        side: three.DoubleSide,
        forceSinglePass: true,
      }),
    );
    const mesh = new three.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    scene.add(mesh);
  }
  const plane = own(new three.PlaneGeometry(2, 2));
  layer(world, plane, shader.plane, shader.ring);
  function attribute(g: Geometry, name: string, values: number[], size: number) {
    g.setAttribute(name, new three.Float32BufferAttribute(values, size));
  }
  function quad() {
    const g = own(new three.InstancedBufferGeometry());
    attribute(g, 'position', [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3);
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  }
  function cube() {
    const g = own(new three.InstancedBufferGeometry());
    // Only front, top and right are visible from the fixed portrait camera.
    attribute(
      g,
      'position',
      [-1, -1, 1, 1, -1, 1, 1, 1, 1, -1, 1, 1, -1, -1, -1, 1, -1, -1, 1, 1, -1, -1, 1, -1],
      3,
    );
    g.setIndex([0, 1, 2, 0, 2, 3, 3, 2, 6, 3, 6, 7, 1, 5, 6, 1, 6, 2]);
    return g;
  }
  for (const batch of [bits.fine, bits.coarse]) {
    const grains = batch === bits.coarse ? cube() : quad();
    for (const [name, values] of Object.entries({
      origin: batch.centres,
      frame: batch.frames,
      shape: batch.masks,
      finish: batch.finish,
    })) {
      grains.setAttribute(name, new three.InstancedBufferAttribute(new Float32Array(values), 4));
    }
    grains.instanceCount = batch.centres.length / 4;
    layer(world, grains, shader.grainVertex, shader.grainFragment, 2);
  }
  const ribbons = own(new three.BufferGeometry());
  const tangent = hair.points.map((v, i) => {
    const t = hair.strand[Math.floor(i / 3) * 4 + 1];
    return (t === 1 ? v : hair.points[i + 6]!) - (t === 0 ? v : hair.points[i - 6]!);
  });
  attribute(ribbons, 'position', hair.points, 3);
  attribute(ribbons, 'across', tangent, 3);
  attribute(ribbons, 'fibre', hair.strand, 4);
  ribbons.setIndex(hair.indices);
  layer(world, ribbons, shader.hairVertex, shader.hairFragment, 3);

  const streams = quad();
  const paths = new Float32Array(3 * 16384);
  const routes = new three.InstancedBufferAttribute(paths, 3);
  streams.setAttribute('route', routes);
  streams.instanceCount = 0;
  layer(world, streams, shader.streamVertex, shader.flat, 1);
  function route() {
    const ids = destinations(data);
    const count = ids.length;
    let n = 0;
    if (count) {
      const samples = Math.min(96, Math.floor(16384 / count));
      for (let i = 0; i < count; i++) {
        const id = modules.indexOf(ids[i]!);
        for (let j = 0; j < samples; j++) {
          paths[n++] = (j + ((i * 0.618) % 1)) / samples;
          paths[n++] = id;
          paths[n++] = (i - (count - 1) * 0.5) * Math.min(1, 8 / count);
        }
      }
    }
    streams.instanceCount = n / 3;
    routes.needsUpdate = true;
  }
  route();

  const horizontal = new three.Scene(),
    composite = new three.Scene();
  const dx = { value: [1, 0] },
    dy = { value: [0, 1] };
  function bloom(scene: Pass, source: Target, stepUV: typeof dx) {
    layer(scene, plane, shader.plane, shader.blur, 0, {
      source: { value: source.texture },
      base: { value: surface.texture },
      stepUV,
      composite: { value: scene === composite },
    });
  }
  bloom(horizontal, surface, dx);
  bloom(composite, glow, dy);
  let textureBytes = 0,
    frame = 0,
    last = 0,
    elapsed = 0,
    nextBlink = 3.14,
    blinkNumber = 0;
  let lastStats = '';
  let paused = true,
    disposed = false,
    reduced = !!options.reduced;
  const pointer = [0, 0];
  function track(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    pointer[0] = unit((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer[1] = 1 - unit((e.clientY - rect.top) / rect.height) * 2;
  }
  window.addEventListener('pointermove', track, { passive: true });
  function schedule() {
    if (!frame && !paused && !disposed) frame = requestAnimationFrame(draw);
  }
  function draw(now: number) {
    frame = 0;
    if (paused || disposed) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    blend = reduced ? 1 : Math.min(1, blend + dt / 0.46);
    const ease = blend * blend * (3 - 2 * blend);
    for (let i = 0; i < pose.length; i++) {
      const interpolated = start[i]! + (target[i]! - start[i]!) * ease;
      pose[i] =
        i >= 6 && i < 10 && !reduced
          ? pose[i]! + (target[i]! - pose[i]!) * (1 - Math.exp(-dt * 28))
          : interpolated;
    }
    const liveDelta = dt * (1 - pose[0]!);
    if (!reduced) elapsed += liveDelta;
    u.clock.value = reduced ? 0 : elapsed;
    if (elapsed > nextBlink + 0.25)
      nextBlink += 2.6 + 2.85 * Math.abs(Math.sin(++blinkNumber * 7.7));
    const phase = unit((elapsed - nextBlink) / 0.24);
    u.blink.value = reduced ? 0 : Math.sin(phase * Math.PI) ** 2 * (1 - pose[0]!);
    for (let i = 0; i < 2; i++) {
      const attention = Math.floor((elapsed + 0.3 * Math.sin(elapsed)) / 1.91);
      const aim = 0.7 * pointer[i]! + 0.37 * Math.sin(attention * (i ? 4.9 : 2.1));
      u.gaze.value[i] = reduced
        ? 0
        : u.gaze.value[i]! + (aim - u.gaze.value[i]!) * (1 - Math.exp(-liveDelta * 6));
    }
    if (data.state !== 'thinking' && blend === 1) streams.instanceCount = 0;
    renderer.info.reset();
    renderer.setRenderTarget(surface);
    renderer.render(world, camera);
    renderer.setRenderTarget(glow);
    renderer.render(horizontal, camera);
    renderer.setRenderTarget(null);
    renderer.render(composite, camera);
    const { calls, triangles } = renderer.info.render;
    const stats = [calls, triangles, textureBytes].join();
    if (stats !== lastStats) {
      lastStats = stats;
      canvas.dataset.drawCalls = String(calls);
      canvas.dataset.triangles = String(triangles);
      canvas.dataset.textureBytes = String(textureBytes);
    }
    options.onRender?.({ calls, triangles, textureBytes });
    if (!reduced && (blend < 1 || data.state !== 'offline')) schedule();
  }
  return {
    update(next: AvatarProps) {
      const values = readPose(next);
      if (values.some((v, i) => (i < 6 || i >= 10) && v !== target[i])) {
        start = pose.slice();
        blend = 0;
      }
      const reroute =
        data.toolCalls !== next.toolCalls ||
        data.state !== next.state ||
        data.modules?.join() !== next.modules?.join();
      target = values;
      data = next;
      if (reroute && next.state === 'thinking') route();
      schedule();
    },
    setReducedMotion(on: boolean) {
      reduced = on;
      schedule();
    },
    resize(w: number, h: number, dpr: number) {
      if (w <= 0 || h <= 0) return;
      const ratio = Math.min(2, dpr, 2050 / Math.max(w, h));
      const width = Math.max(1, Math.round(w * ratio)),
        height = Math.max(1, Math.round(h * ratio));
      renderer.setSize(width, height, false);
      const scale = Math.max(416 / height, 422 / width);
      u.extent.value = [width * scale, height * scale];
      const aa = Math.min(2, 2060 / Math.max(width, height));
      const sw = Math.ceil(width * aa),
        sh = Math.ceil(height * aa);
      const qw = Math.ceil(sw / 4),
        qh = Math.ceil(sh / 4);
      u.pixel.value = scale / aa;
      surface.setSize(sw, sh);
      glow.setSize(qw, qh);
      dx.value = [1 / qw, 0];
      dy.value = [0, 1 / qh];
      textureBytes = (sw * sh + qw * qh) * 4;
      schedule();
    },
    resume() {
      if (paused) {
        paused = false;
        last = 0;
        schedule();
      }
    },
    pause() {
      paused = true;
      cancelAnimationFrame(frame);
      frame = 0;
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', track);
      for (const resource of resources) resource.dispose();
      renderer.dispose();
    },
  };
}
