import {
  createAtmosphereShellMaterial,
  createCloudShellMaterial,
  createHeroPlanetMaterial,
  createSkyDomeMaterial,
  type ShaderThreeLike,
} from '../../../shell/solar/solarShaders';
import {
  computeSolarPixelRatio,
  OVERVIEW_PLANET_STYLES,
  PLANET_SPECS,
  SKY_DOME_TEXTURE_URL,
  SKY_EXPOSURE,
  SOLAR_MSAA_MAX_BACKING_PIXELS,
  SOLAR_TEXTURE_ANISOTROPY_CAP,
  TONE_MAPPING_EXPOSURE,
} from '../../../shell/solar/solarConfig';
import type { ThreeModuleLike } from '../../../shell/solar/solarScene';
import { cameraDistance, GLOBE_FOV, sunPosition, toVector, type GlobeFrame, type LatLon } from './globe';

/** The shared shaders expect the Sun at the origin, so the planet sits this far from it. */
const SUN_DISTANCE = 200;
const CLOUD_TURN_PER_MS = (2 * Math.PI) / (40 * 60_000);

export interface EarthScene {
  render: (view: LatLon, frame: GlobeFrame, now: Date, cloudMs: number) => void;
  dispose: () => void;
}

export function createEarthScene(
  three: ThreeModuleLike,
  canvas: HTMLCanvasElement,
  onTexture: (state: 'loading' | 'ready' | 'failed') => void,
): EarthScene {
  const spec = PLANET_SPECS.find((item) => item.id === 'earth')!;
  const shaders = three as unknown as ShaderThreeLike;
  const ratio = computeSolarPixelRatio(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio);
  const pixels = canvas.clientWidth * canvas.clientHeight * ratio * ratio;
  const renderer = new three.WebGLRenderer({
    canvas,
    antialias: pixels <= SOLAR_MSAA_MAX_BACKING_PIXELS,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = three.ACESFilmicToneMapping;
  renderer.toneMappingExposure = TONE_MAPPING_EXPOSURE;
  renderer.outputColorSpace = three.SRGBColorSpace;

  const anisotropy = Math.min(SOLAR_TEXTURE_ANISOTROPY_CAP, renderer.capabilities?.getMaxAnisotropy?.() ?? 1);
  const owned: { dispose: () => void }[] = [];
  const own = <T extends { dispose: () => void }>(item: T): T => {
    owned.push(item);
    return item;
  };
  const stop = new AbortController();
  const pictures: ImageBitmap[] = [];
  let left = 6;
  const load = (url: string, color: boolean) => {
    const texture = own(new three.Texture!());
    // Decoded off the main thread. Six 4K pictures decoded on it freeze the app for about a second.
    fetch(url, { signal: stop.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.blob();
      })
      .then((blob) => createImageBitmap(blob, { imageOrientation: 'flipY', colorSpaceConversion: 'none' }))
      .then((image) => {
        if (stop.signal.aborted) return image.close();
        pictures.push(image);
        Object.assign(texture, { image, needsUpdate: true });
      })
      .catch((error: unknown) => {
        if (stop.signal.aborted) return;
        console.warn(`Earth picture did not load: ${url}`, error);
        // Without the land there is no Earth to show. The other pictures only add to it.
        if (url === spec.textureUrl) onTexture('failed');
      })
      .finally(() => {
        left -= 1;
        if (!stop.signal.aborted) onTexture(left === 0 ? 'ready' : 'loading');
      });
    texture.flipY = false;
    texture.wrapS = three.RepeatWrapping;
    texture.colorSpace = color ? three.SRGBColorSpace : three.NoColorSpace;
    texture.anisotropy = anisotropy;
    return texture;
  };

  const scene = new three.Scene();
  const camera = new three.PerspectiveCamera(GLOBE_FOV, 1, 0.1, 600);
  const planet = new three.Group();
  scene.add(planet);

  const clouds = load(spec.cloudsTextureUrl!, true);
  const ground = own(
    createHeroPlanetMaterial(shaders, {
      spec: { ...spec, radius: 1 },
      overviewStyle: OVERVIEW_PLANET_STYLES.earth!,
      map: load(spec.textureUrl, true),
      normalMap: load(spec.normalTextureUrl!, false),
      nightMap: load(spec.nightTextureUrl!, true),
      specularMap: load(spec.specularTextureUrl!, false),
      cloudsMap: clouds,
      ringMap: null,
      sunDir: new three.Vector3(0, 0, 1),
    }),
  );
  // Half the planet can be in the dark here, so it needs more night light and a thinner dusk than the hero view.
  ground.uniforms.uOverviewMix!.value = 1;
  ground.uniforms.uNightLift!.value = 1.6;
  ground.uniforms.uTwilight!.value = 0.3;
  const cloudShell = own(createCloudShellMaterial(shaders, clouds, { opacity: 0.6 }));
  const air = own(createAtmosphereShellMaterial(shaders, spec.atmoColor!, spec.atmoStrength ?? 0.6));
  const sky = own(createSkyDomeMaterial(shaders, load(SKY_DOME_TEXTURE_URL, true), SKY_EXPOSURE * 0.35));

  const mesh = (radius: number, material: unknown) =>
    new three.Mesh(own(new three.SphereGeometry(radius, 128, 96)), material as never);
  const cloudMesh = mesh(1.008, cloudShell);
  const skyMesh = mesh(400, sky);
  planet.add(mesh(1, ground)).add(cloudMesh).add(mesh(1.045, air));
  scene.add(skyMesh);
  // This narrow camera magnifies the sky picture into smudges, so it stays a faint haze and the stars are real points.
  const spots = new Float32Array(5000 * 3);
  for (let i = 0; i < spots.length; i += 3) {
    const y = Math.random() * 2 - 1;
    const turn = Math.random() * 2 * Math.PI;
    const flat = Math.sqrt(1 - y * y);
    spots.set([Math.cos(turn) * flat * 390, y * 390, Math.sin(turn) * flat * 390], i);
  }
  const starShape = own(new three.BufferGeometry());
  starShape.setAttribute?.('position', new three.BufferAttribute(spots, 3));
  const stars = new three.Points(
    starShape,
    own(new three.PointsMaterial({ color: '#dfe8ff', size: 1.3, sizeAttenuation: false, transparent: true, opacity: 0.7 })),
  );
  scene.add(stars);

  let size = '';
  return {
    render(view, frame, now, cloudMs) {
      const { width, height } = frame;
      const nextSize = `${width}x${height}@${window.devicePixelRatio}`;
      if (nextSize !== size) {
        size = nextSize;
        renderer.setPixelRatio(computeSolarPixelRatio(width, height, window.devicePixelRatio));
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
      }
      const sun = toVector(sunPosition(now));
      const center = [-sun[0] * SUN_DISTANCE, -sun[1] * SUN_DISTANCE, -sun[2] * SUN_DISTANCE] as const;
      const eye = toVector(view);
      const distance = cameraDistance(frame);
      planet.position.set(...center);
      camera.position.set(
        center[0] + eye[0] * distance,
        center[1] + eye[1] * distance,
        center[2] + eye[2] * distance,
      );
      skyMesh.position.copy(camera.position);
      stars.position.copy(camera.position);
      camera.lookAt(...center);
      camera.setViewOffset?.(width, height, width / 2 - frame.cx, height / 2 - frame.cy, width, height);
      camera.updateProjectionMatrix();
      cloudMesh.rotation.y = cloudMs * CLOUD_TURN_PER_MS;
      ground.uniforms.uCloudUvOffset!.value = -cloudMesh.rotation.y / (2 * Math.PI);
      renderer.render(scene, camera);
    },
    dispose() {
      stop.abort();
      owned.forEach((item) => item.dispose());
      pictures.forEach((image) => image.close());
      renderer.dispose();
      renderer.getContext?.().getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
