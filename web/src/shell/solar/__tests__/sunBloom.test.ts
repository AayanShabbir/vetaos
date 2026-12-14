import { describe, expect, it } from 'vitest';
import { createSunBloom } from '../sunBloom';

function fakeThree() {
  const log: string[] = [];
  const sizes: Array<[number, number]> = [];
  class RT {
    texture = { id: sizes.length };
    constructor() {
      sizes.push([0, 0]);
    }
    setSize(w: number, h: number) {
      sizes.push([w, h]);
    }
    dispose() {}
  }
  const three = {
    WebGLRenderTarget: RT,
    ShaderMaterial: class {
      uniforms: Record<string, { value: unknown }>;
      constructor(opts: { uniforms: Record<string, { value: unknown }> }) {
        this.uniforms = opts.uniforms;
      }
      dispose() {}
    },
    PlaneGeometry: class {
      dispose() {}
    },
    Mesh: class {},
    Scene: class {
      add() {
        log.push('quad');
      }
    },
    OrthographicCamera: class {},
  };
  return { three, log, sizes };
}

describe('sun bloom compositor', () => {
  it('runs the scene into an HDR target, then bright pass, blur passes and composite to the canvas', () => {
    const { three } = fakeThree();
    const targets: Array<unknown> = [];
    const renders: Array<{ scene: unknown; target: unknown }> = [];
    const renderer = {
      setRenderTarget(target: unknown) {
        targets.push(target);
      },
      render(scene: unknown) {
        renders.push({ scene, target: targets[targets.length - 1] });
      },
    };
    const bloom = createSunBloom(three, renderer, 1440, 900)!;
    expect(bloom).not.toBeNull();

    const scene = { name: 'world' };
    const camera = { name: 'camera' };
    bloom.render(scene, camera);

    // First render is the world into the half-float target, last render is the composite to screen.
    expect(renders[0]!.scene).toBe(scene);
    expect(renders[0]!.target).not.toBeNull();
    expect(renders[renders.length - 1]!.target).toBeNull();
    // 1 scene + 1 bright + 3 * 2 blur + 1 composite.
    expect(renders.length).toBe(9);
  });

  it('falls back to a direct render when render targets are unavailable', () => {
    const renders: unknown[] = [];
    const renderer = {
      setRenderTarget() {},
      render(scene: unknown) {
        renders.push(scene);
      },
    };
    const bloom = createSunBloom({}, renderer, 1440, 900);
    expect(bloom).toBeNull();
    expect(renders.length).toBe(0);
  });

  it('resizes every pass target with the viewport', () => {
    const { three, sizes } = fakeThree();
    const bloom = createSunBloom(three, { setRenderTarget() {}, render() {} }, 1440, 900)!;
    const before = sizes.length;
    bloom.setSize(1024, 600);
    // Four targets, each resized once.
    expect(sizes.length).toBe(before + 4);
    expect(sizes[sizes.length - 1]).toEqual([256, 150]);
  });
});
