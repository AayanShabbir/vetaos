import { DOWN_FRAG, FINAL_FRAG, SCREEN_VERT, UP_FRAG } from './shaders';
import { plateGeometry } from './geometry';
import type { Material, Object3D, ReactorThree, Renderer, Target } from './three';

const LEVELS = 5;

export interface Bloom {
  render(scene: Object3D, camera: Object3D): void;
  setSize(width: number, height: number): void;
  setGround(rgb: readonly number[]): void;
  /** Bytes held by the render targets. */
  bytes(): number;
  dispose(): void;
}

/** Scene in half float with 4x edge smoothing, then five halvings, then back up, then to the screen. 11 draws. */
export function createBloom(three: ReactorThree, renderer: Renderer): Bloom {
  const options = {
    type: three.HalfFloatType,
    format: three.RGBAFormat,
    minFilter: three.LinearFilter,
    magFilter: three.LinearFilter,
    stencilBuffer: false,
    generateMipmaps: false,
  };
  const picture = new three.WebGLRenderTarget(4, 4, { ...options, depthBuffer: true, samples: 4 });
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
      renderer.setRenderTarget(picture);
      renderer.clear();
      renderer.render(scene, view);
      let from: Target = picture;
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
      draw(null, final, picture, size);
    },
    setSize(nextWidth, nextHeight) {
      width = nextWidth;
      height = nextHeight;
      picture.setSize(width, height);
      steps.forEach((step, level) => {
        step.width = Math.max(1, width >> (level + 1));
        step.height = Math.max(1, height >> (level + 1));
        step.target.setSize(step.width, step.height);
      });
    },
    setGround(rgb) {
      final.uniforms.uGround!.value = rgb;
    },
    bytes: () =>
      // 4 samples of colour (8 bytes) and depth (4), and the flat copy.
      width * height * (4 * 12 + 8) +
      steps.reduce((sum, step) => sum + step.width * step.height * 8, 0),
    dispose() {
      picture.dispose();
      for (const step of steps) step.target.dispose();
      for (const item of [down, up, final, quad]) item.dispose();
    },
  };
}
