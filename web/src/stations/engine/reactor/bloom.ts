import { COPY_FRAG, DOWN_FRAG, FINAL_FRAG, SCREEN_VERT, UP_FRAG } from './shaders';
import { plateGeometry } from './geometry';
import type { Camera, Material, Object3D, ReactorThree, Renderer, Target } from './three';

const LEVELS = 5;
/** Bytes for one pixel: half-float colour, and depth. The 24-bit depth takes four on a GPU. */
const COLOR = 8;
const DEPTH = 4;
const SAMPLES = 4;

/**
 * The smooth picture needs 60 bytes a pixel while it is drawn, and 8 after. So a large one is drawn in
 * tiles, one after another, through one small target. Same pixels, a third of the memory, more draw calls.
 */
export function tilesFor(side: number): readonly [across: number, down: number] {
  if (side <= 900) return [1, 1];
  return side <= 1440 ? [2, 2] : [2, 3];
}

/** GPU memory of the render targets for a picture of this size, without the canvas's own buffers. */
export function targetBytes(width: number, height: number): number {
  const [across, down] = tilesFor(Math.max(width, height));
  const tile = Math.ceil(width / across) * Math.ceil(height / down);
  // three.js also gives the smoothed-out picture a depth buffer of its own, beside the one with samples.
  let sum = tile * (SAMPLES * (COLOR + DEPTH) + COLOR + DEPTH);
  if (across * down > 1) sum += width * height * COLOR;
  for (let level = 1; level <= LEVELS; level += 1)
    sum += Math.max(1, width >> level) * Math.max(1, height >> level) * COLOR;
  return sum;
}

export interface Bloom {
  render(scene: Object3D, camera: Camera): void;
  setSize(width: number, height: number): void;
  setGround(rgb: readonly number[]): void;
  /** Bytes held by the render targets. */
  bytes(): number;
  dispose(): void;
}

/** Scene in half float with 4x edge smoothing, then five halvings, then back up, then to the screen. */
export function createBloom(three: ReactorThree, renderer: Renderer): Bloom {
  const options = {
    type: three.HalfFloatType,
    format: three.RGBAFormat,
    minFilter: three.LinearFilter,
    magFilter: three.LinearFilter,
    stencilBuffer: false,
    generateMipmaps: false,
  };
  const picture = new three.WebGLRenderTarget(4, 4, {
    ...options,
    depthBuffer: true,
    samples: SAMPLES,
  });
  const whole = new three.WebGLRenderTarget(4, 4, { ...options, depthBuffer: false });
  const steps: { target: Target; width: number; height: number }[] = Array.from(
    { length: LEVELS },
    () => ({
      target: new three.WebGLRenderTarget(4, 4, { ...options, depthBuffer: false }),
      width: 4,
      height: 4,
    }),
  );
  let width = 4;
  let height = 4;

  const material = (
    fragmentShader: string,
    uniforms: Record<string, unknown>,
    add = false,
  ): Material =>
    new three.RawShaderMaterial({
      glslVersion: three.GLSL3,
      vertexShader: SCREEN_VERT,
      fragmentShader,
      uniforms: Object.fromEntries(
        Object.entries(uniforms).map(([key, value]) => [key, { value }]),
      ),
      depthTest: false,
      depthWrite: false,
      blending: add ? three.CustomBlending : three.NoBlending,
      ...(add
        ? { blendSrc: three.OneFactor, blendDst: three.OneFactor, blendEquation: three.AddEquation }
        : {}),
    });
  const copy = material(COPY_FRAG, { uFrom: null });
  const down = material(DOWN_FRAG, { uFrom: null, uTexel: [0, 0], uFirst: 1 });
  const up = material(UP_FRAG, { uFrom: null, uTexel: [0, 0], uGain: 1 }, true);
  const final = material(FINAL_FRAG, {
    uFrom: null,
    uBloom: null,
    uGround: [0, 0, 0],
    uStrength: 0.2,
  });

  const quad = plateGeometry(three, 1, false);
  const mesh = new three.Mesh(quad, down);
  mesh.frustumCulled = false;
  const screen = new three.Scene();
  screen.add(mesh);
  const camera = new three.PerspectiveCamera(50, 1, 0.1, 10);

  const draw = (
    to: Target | null,
    using: Material,
    from: Target,
    size: readonly [number, number],
  ) => {
    using.uniforms.uFrom!.value = from.texture;
    if (using.uniforms.uTexel) using.uniforms.uTexel.value = [1 / size[0], 1 / size[1]];
    mesh.material = using;
    renderer.setRenderTarget(to);
    renderer.render(screen, camera);
  };

  return {
    render(scene, view) {
      const [across, rows] = tilesFor(Math.max(width, height));
      const tiled = across * rows > 1;
      const w = Math.ceil(width / across);
      const h = Math.ceil(height / rows);
      for (let tile = 0; tile < across * rows; tile += 1) {
        const x = (tile % across) * w;
        const y = Math.floor(tile / across) * h;
        // The camera counts from the top, the target from the bottom.
        if (tiled) view.setViewOffset(width, height, x, height - y - h, w, h);
        else view.clearViewOffset();
        renderer.setRenderTarget(picture);
        renderer.clear();
        renderer.render(scene, view);
        if (!tiled) break;
        whole.viewport.set(x, y, w, h);
        draw(whole, copy, picture, [w, h]);
      }
      const full = tiled ? whole : picture;
      let from: Target = full;
      let size: [number, number] = [width, height];
      steps.forEach((step, level) => {
        down.uniforms.uFirst!.value = level === 0 ? 1 : 0;
        draw(step.target, down, from, size);
        from = step.target;
        size = [step.width, step.height];
      });
      for (let level = LEVELS - 1; level > 0; level -= 1) {
        const small = steps[level]!;
        up.uniforms.uGain!.value = 0.9;
        draw(steps[level - 1]!.target, up, small.target, [small.width, small.height]);
      }
      final.uniforms.uBloom!.value = steps[0]!.target.texture;
      draw(null, final, full, size);
    },
    setSize(nextWidth, nextHeight) {
      width = nextWidth;
      height = nextHeight;
      const [across, rows] = tilesFor(Math.max(width, height));
      picture.setSize(Math.ceil(width / across), Math.ceil(height / rows));
      if (across * rows > 1) whole.setSize(width, height);
      else whole.setSize(4, 4);
      steps.forEach((step, level) => {
        step.width = Math.max(1, width >> (level + 1));
        step.height = Math.max(1, height >> (level + 1));
        step.target.setSize(step.width, step.height);
      });
    },
    setGround(rgb) {
      final.uniforms.uGround!.value = rgb;
    },
    bytes: () => targetBytes(width, height),
    dispose() {
      picture.dispose();
      whole.dispose();
      for (const step of steps) step.target.dispose();
      for (const item of [copy, down, up, final, quad]) item.dispose();
    },
  };
}
