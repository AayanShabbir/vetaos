import { describe, expect, it } from 'vitest';
import { createSunBloom } from '../sunBloom';

function fakeThree() {
  const log: string[] = [];
  const sizes: Array<[number, number]> = [];
  class RT {
    texture = { id: sizes.length };
    constructor(w = 0, h = 0) {
      sizes.push([w, h]);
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

  it('skips the redundant clear on full-target quad passes and restores autoClear', () => {
    const { three } = fakeThree();
    const autoClearAtRender: Array<boolean | undefined> = [];
    const renderer = {
      autoClear: true as boolean | undefined,
      setRenderTarget() {},
      render() {
        autoClearAtRender.push(this.autoClear);
      },
    };
    const bloom = createSunBloom(three, renderer, 1440, 900)!;
    bloom.render({ name: 'world' }, { name: 'camera' });
    // Scene render into the HDR target clears; every fullscreen quad pass covers its whole target.
    expect(autoClearAtRender[0]).toBe(true);
    for (const value of autoClearAtRender.slice(1)) expect(value).toBe(false);
    expect(renderer.autoClear).toBe(true);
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

  it('renders the HDR scene target at the capped scale while the bloom chain keeps its full-resolution radius', () => {
    const { three, sizes } = fakeThree();
    const bloom = createSunBloom(three, { setRenderTarget() {}, render() {} }, 2880, 1800, 0.75)!;
    // Scene target scaled to 2160x1350; bright + 2 blur targets stay at width/4 = 720x450.
    expect(sizes.slice(0, 4)).toEqual([
      [2160, 1350],
      [720, 450],
      [720, 450],
      [720, 450],
    ]);
    // A later resize re-applies the same scale unless a new one is given.
    bloom.setSize(2880, 1800);
    expect(sizes.slice(4, 8)).toEqual([
      [2160, 1350],
      [720, 450],
      [720, 450],
      [720, 450],
    ]);
    // Resizing back to an ordinary-DPI size with scale 1 restores the native intermediate.
    bloom.setSize(2880, 1800, 1);
    expect(sizes.slice(8, 12)).toEqual([
      [2880, 1800],
      [720, 450],
      [720, 450],
      [720, 450],
    ]);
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
