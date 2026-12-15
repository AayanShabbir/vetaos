// Hand-rolled HDR bloom for the Sun close-up.
//
// three is vendored as a single minified module in this repo (no node_modules/three,
// no examples/jsm), so EffectComposer/UnrealBloomPass cannot be imported without a
// package change. These are the same passes: scene -> half-float HDR target -> soft
// bright pass -> separable gaussian -> ACES composite, all on raw three primitives.

interface BloomTarget {
  texture: unknown;
  setSize(width: number, height: number): void;
  dispose(): void;
}

interface BloomMaterial {
  uniforms: Record<string, { value: unknown }>;
  dispose(): void;
}

interface BloomScene {
  add(obj: unknown): void;
}

interface BloomRenderer {
  setRenderTarget(target: BloomTarget | null): void;
  render(scene: unknown, camera: unknown): void;
  autoClear?: boolean;
}

interface BloomThree {
  WebGLRenderTarget: new (width: number, height: number, opts?: Record<string, unknown>) => BloomTarget;
  ShaderMaterial: new (opts: Record<string, unknown>) => BloomMaterial;
  PlaneGeometry: new (width: number, height: number) => unknown;
  Mesh: new (geo: unknown, mat: unknown) => { material: unknown };
  Scene: new () => BloomScene;
  OrthographicCamera: new (l: number, r: number, t: number, b: number, n: number, f: number) => unknown;
  HalfFloatType?: unknown;
  LinearFilter?: unknown;
  ClampToEdgeWrapping?: unknown;
}

export interface SunBloom {
  render(scene: unknown, camera: unknown): void;
  setSize(width: number, height: number, sceneScale?: number): void;
  dispose(): void;
}

const FULLSCREEN_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const BRIGHT_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform vec2 uTexel;
  uniform float uThreshold;
  uniform float uKnee;
  varying vec2 vUv;
  void main() {
    // 4-tap box while downsampling to a quarter of the frame.
    vec3 c = texture2D(tScene, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
    c += texture2D(tScene, vUv + uTexel * vec2(1.0, -1.0)).rgb;
    c += texture2D(tScene, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
    c += texture2D(tScene, vUv + uTexel * vec2(1.0, 1.0)).rgb;
    c *= 0.25;
    float br = max(c.r, max(c.g, c.b));
    float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 1e-4);
    float w = max(soft, br - uThreshold) / max(br, 1e-4);
    gl_FragColor = vec4(c * w, 1.0);
  }
`;

const BLUR_FRAG = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 uDir;
  varying vec2 vUv;
  void main() {
    vec3 s = texture2D(tSrc, vUv).rgb * 0.2270;
    s += (texture2D(tSrc, vUv + uDir * 1.3846).rgb + texture2D(tSrc, vUv - uDir * 1.3846).rgb) * 0.3162;
    s += (texture2D(tSrc, vUv + uDir * 3.2307).rgb + texture2D(tSrc, vUv - uDir * 3.2307).rgb) * 0.0702;
    gl_FragColor = vec4(s, 1.0);
  }
`;

const COMPOSITE_FRAG = /* glsl */ `
  uniform sampler2D tScene;
  uniform sampler2D tBloom;
  uniform float uStrength;
  uniform float uExposure;
  varying vec2 vUv;
  // Narkowicz ACES fit: keeps HDR plasma from clipping to flat white.
  vec3 aces(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    vec3 b = texture2D(tBloom, vUv).rgb;
    vec3 base = aces(c * uExposure);
    // Glare adds where the frame is dark, so it reads as light spilling into space instead of
    // washing the disc flat.
    float mask = 1.0 - clamp(dot(base, vec3(0.3333)), 0.0, 1.0);
    base += b * uStrength * (0.45 + 0.55 * mask);
    // ACES desaturates near the top; bring the warm photosphere tint back after tone mapping.
    float luma = dot(base, vec3(0.2126, 0.7152, 0.0722));
    base = mix(vec3(luma), base, 1.22);
    gl_FragColor = vec4(clamp(base, 0.0, 1.0), 1.0);
    #include <colorspace_fragment>
  }
`;

export function createSunBloom(three: unknown, renderer: unknown, width: number, height: number, sceneScale = 1): SunBloom | null {
  const T = three as BloomThree;
  const r = renderer as BloomRenderer;
  if (!T.WebGLRenderTarget || !T.ShaderMaterial || !T.PlaneGeometry || !T.OrthographicCamera || !T.Scene) return null;

  const rtOpts = {
    type: T.HalfFloatType,
    minFilter: T.LinearFilter,
    magFilter: T.LinearFilter,
    wrapS: T.ClampToEdgeWrapping,
    wrapT: T.ClampToEdgeWrapping,
    depthBuffer: false,
    stencilBuffer: false,
  };
  const BLUR_DIV = 4;
  const passes = 3;
  // Only the HDR scene target follows the scale; the bright/blur targets stay at width/4 so the
  // glow keeps the same screen-space radius at every scale.
  let scale = Number.isFinite(sceneScale) && sceneScale > 0 ? Math.min(sceneScale, 1) : 1;
  const scaled = (value: number) => Math.max(1, Math.round(value * scale));
  let sw = scaled(width);
  let sh = scaled(height);

  const sceneRT = new T.WebGLRenderTarget(sw, sh, { ...rtOpts, depthBuffer: true });
  let bw = Math.max(1, Math.floor(width / BLUR_DIV));
  let bh = Math.max(1, Math.floor(height / BLUR_DIV));
  const brightRT = new T.WebGLRenderTarget(bw, bh, rtOpts);
  const blurA = new T.WebGLRenderTarget(bw, bh, rtOpts);
  const blurB = new T.WebGLRenderTarget(bw, bh, rtOpts);

  const material = (frag: string, uniforms: Record<string, { value: unknown }>) =>
    new T.ShaderMaterial({
      uniforms,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: frag,
      depthTest: false,
      depthWrite: false,
    });

  const brightMat = material(BRIGHT_FRAG, {
    tScene: { value: sceneRT.texture },
    uTexel: { value: { x: 1 / Math.max(sw, 1), y: 1 / Math.max(sh, 1) } },
    // Whole disc sits above 1.0 in HDR; threshold there so bloom comes from plasma, not from the dark sky.
    uThreshold: { value: 0.55 },
    uKnee: { value: 0.40 },
  });
  const blurMat = material(BLUR_FRAG, {
    tSrc: { value: brightRT.texture },
    uDir: { value: { x: 0, y: 0 } },
  });
  const compositeMat = material(COMPOSITE_FRAG, {
    tScene: { value: sceneRT.texture },
    tBloom: { value: blurB.texture },
    uStrength: { value: 1.0 },
    uExposure: { value: 0.66 },
  });

  const quad = new T.PlaneGeometry(2, 2);
  const quadScene = new T.Scene();
  const quadCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // One quad, material swapped per pass: several fullscreen meshes in one scene get
  // re-ordered by program id and each pass would draw over the previous one.
  const quadMesh = new T.Mesh(quad, brightMat);
  quadScene.add(quadMesh);

  let enabled = true;

  function pass(mat: BloomMaterial, target: BloomTarget | null) {
    quadMesh.material = mat;
    r.setRenderTarget(target);
    r.render(quadScene, quadCam);
  }

  return {
    render(scene, camera) {
      if (!enabled) {
        r.render(scene, camera);
        return;
      }
      const prevAutoClear = r.autoClear;
      try {
        r.setRenderTarget(sceneRT);
        r.render(scene, camera);

        // Every quad pass draws over its whole target, so the per-pass clear is pure fill.
        r.autoClear = false;
        pass(brightMat, brightRT);

        let src: BloomTarget = brightRT;
        for (let i = 0; i < passes; i += 1) {
          const step = 1.5 + i * 3.5;
          blurMat.uniforms.tSrc!.value = src.texture;
          blurMat.uniforms.uDir!.value = { x: step / bw, y: 0 };
          pass(blurMat, blurA);
          blurMat.uniforms.tSrc!.value = blurA.texture;
          blurMat.uniforms.uDir!.value = { x: 0, y: step / bh };
          pass(blurMat, blurB);
          src = blurB;
        }

        compositeMat.uniforms.tBloom!.value = blurB.texture;
        pass(compositeMat, null);
      } catch {
        // Half-float render targets unavailable: fall back to the direct 8-bit path.
        enabled = false;
        r.autoClear = prevAutoClear ?? true;
        r.setRenderTarget(null);
        r.render(scene, camera);
      } finally {
        if (prevAutoClear !== undefined) r.autoClear = prevAutoClear;
      }
    },
    setSize(nextWidth, nextHeight, nextSceneScale) {
      if (nextSceneScale !== undefined) {
        scale = Number.isFinite(nextSceneScale) && nextSceneScale > 0 ? Math.min(nextSceneScale, 1) : 1;
      }
      sw = scaled(nextWidth);
      sh = scaled(nextHeight);
      sceneRT.setSize(sw, sh);
      bw = Math.max(1, Math.floor(nextWidth / BLUR_DIV));
      bh = Math.max(1, Math.floor(nextHeight / BLUR_DIV));
      brightRT.setSize(bw, bh);
      blurA.setSize(bw, bh);
      blurB.setSize(bw, bh);
      brightMat.uniforms.uTexel!.value = { x: 1 / Math.max(sw, 1), y: 1 / Math.max(sh, 1) };
    },
    dispose() {
      sceneRT.dispose();
      brightRT.dispose();
      blurA.dispose();
      blurB.dispose();
      brightMat.dispose();
      blurMat.dispose();
      compositeMat.dispose();
      (quad as { dispose(): void }).dispose();
    },
  };
}
