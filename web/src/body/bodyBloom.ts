import { DOWN_FRAG, FINISH_FRAG, SCREEN_VERT, UP_FRAG } from './bodyShaders';
import type { Geometry, Material, Object3D, Renderer, Target, ThreeLike } from './threeLike';

const STEPS = 5;

export interface BodyBloom {
  target: Target;
  resize(width: number, height: number): void;
  finish(pixel: number): void;
  /** Bytes held by the targets. */
  bytes(): number;
  dispose(): void;
}

/** Scene into a half float target, then down and up a small pyramid, then one finishing pass to the screen. */
export function createBodyBloom(three: ThreeLike, renderer: Renderer, screen: Geometry, samples: number): BodyBloom {
  const options = {
    type: three.HalfFloatType,
    minFilter: three.LinearFilter,
    magFilter: three.LinearFilter,
    depthBuffer: false,
  };
  const target = new three.WebGLRenderTarget(1, 1, { ...options, depthBuffer: true, samples });
  const down = Array.from({ length: STEPS }, () => new three.WebGLRenderTarget(1, 1, options));
  const up = Array.from({ length: STEPS - 1 }, () => new three.WebGLRenderTarget(1, 1, options));
  const camera = new three.Camera();
  const pass = (fragmentShader: string, uniforms: Material['uniforms']): { material: Material; scene: Object3D } => {
    const material = new three.RawShaderMaterial({
      glslVersion: three.GLSL3,
      vertexShader: SCREEN_VERT,
      fragmentShader,
      uniforms,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new three.Mesh(screen, material);
    mesh.frustumCulled = false;
    const scene = new three.Scene();
    scene.add(mesh);
    return { material, scene };
  };
  const sizes = down.map(() => [1, 1] as [number, number]);
  let full: [number, number] = [1, 1];
  const shrink = pass(DOWN_FRAG, { tMap: { value: null }, uTexel: { value: [0, 0] }, uKnee: { value: 0 } });
  const grow = pass(UP_FRAG, {
    tMap: { value: null },
    tBase: { value: null },
    uTexel: { value: [0, 0] },
    uSpread: { value: 0.9 },
  });
  const end = pass(FINISH_FRAG, {
    tScene: { value: target.texture },
    tBloom: { value: up[0]!.texture },
    uPixel: { value: 1 },
    uBloom: { value: 0.16 },
  });
  const draw = (scene: Object3D, to: Target | null) => {
    renderer.setRenderTarget(to);
    renderer.render(scene, camera);
  };
  return {
    target,
    resize(width, height) {
      full = [width, height];
      target.setSize(width, height);
      let [w, h] = [width, height];
      down.forEach((item, i) => {
        [w, h] = [Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2))];
        sizes[i] = [w, h];
        item.setSize(w, h);
        up[i]?.setSize(w, h);
      });
    },
    finish(pixel) {
      down.forEach((to, i) => {
        const [w, h] = i ? sizes[i - 1]! : full;
        shrink.material.uniforms.tMap!.value = (i ? down[i - 1]! : target).texture;
        shrink.material.uniforms.uTexel!.value = [1 / w, 1 / h];
        shrink.material.uniforms.uKnee!.value = i ? 0 : 0.7;
        draw(shrink.scene, to);
      });
      for (let i = STEPS - 2; i >= 0; i -= 1) {
        const [w, h] = sizes[i + 1]!;
        grow.material.uniforms.tMap!.value = (i === STEPS - 2 ? down[i + 1]! : up[i + 1]!).texture;
        grow.material.uniforms.tBase!.value = down[i]!.texture;
        grow.material.uniforms.uTexel!.value = [1 / w, 1 / h];
        draw(grow.scene, up[i]!);
      }
      end.material.uniforms.uPixel!.value = pixel;
      draw(end.scene, null);
    },
    bytes() {
      const px = full[0] * full[1];
      const small = sizes.reduce((sum, [w, h], i) => sum + w * h * (i < STEPS - 1 ? 2 : 1), 0);
      // Colour is 8 bytes and depth 4; the multisampled pair comes on top of the resolved picture.
      return px * 8 + px * Math.max(1, samples) * 12 + small * 8;
    },
    dispose() {
      [target, ...down, ...up, shrink.material, grow.material, end.material].forEach((item) => item.dispose());
    },
  };
}
