import { COPY_FRAG, FINAL_FRAG, SCREEN_VERT } from './shaders';
import { plateGeometry } from './geometry';
import type { Camera, Material, Object3D, ReactorThree, Renderer, Target } from './three';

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

/** Scene in half float with 4x edge smoothing, then to the screen with the ground colour kept exact. */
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
  let width = 4;
  let height = 4;

  const material = (fragmentShader: string, uniforms: Record<string, unknown>): Material =>
    new three.RawShaderMaterial({
      glslVersion: three.GLSL3,
      vertexShader: SCREEN_VERT,
      fragmentShader,
      uniforms: Object.fromEntries(
        Object.entries(uniforms).map(([key, value]) => [key, { value }]),
      ),
      depthTest: false,
      depthWrite: false,
      blending: three.NoBlending,
    });
  const copy = material(COPY_FRAG, { uFrom: null });
  const final = material(FINAL_FRAG, { uFrom: null, uGround: [0, 0, 0] });

  const quad = plateGeometry(three, 1, false);
  const mesh = new three.Mesh(quad, final);
  mesh.frustumCulled = false;
  const screen = new three.Scene();
  screen.add(mesh);
  const camera = new three.PerspectiveCamera(50, 1, 0.1, 10);

  const draw = (to: Target | null, using: Material, from: Target) => {
    using.uniforms.uFrom!.value = from.texture;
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
        draw(whole, copy, picture);
      }
      draw(null, final, tiled ? whole : picture);
    },
    setSize(nextWidth, nextHeight) {
      width = nextWidth;
      height = nextHeight;
      const [across, rows] = tilesFor(Math.max(width, height));
      picture.setSize(Math.ceil(width / across), Math.ceil(height / rows));
      if (across * rows > 1) whole.setSize(width, height);
      else whole.setSize(4, 4);
    },
    setGround(rgb) {
      final.uniforms.uGround!.value = rgb;
    },
    bytes: () => targetBytes(width, height),
    dispose() {
      picture.dispose();
      whole.dispose();
      for (const item of [copy, final, quad]) item.dispose();
    },
  };
}
