/**
 * VetaOS Engine V3 · Photorealistic 3D Earth Observatory (Phase 2)
 * Renders a Three.js textured Earth with solar terminator day/night city-lights
 * blending, Rayleigh atmospheric rim scattering, drifting clouds, geographically
 * grounded harness markers, OrbitControls, preset fly-tos, reduced-motion freeze,
 * and an interactive 2D SVG fallback when WebGL is unavailable.
 */

import * as THREE from '../vendor/three.module.min.js';
import { OrbitControls } from '../vendor/OrbitControls.js';

const EARTH_RADIUS = 1.74;
const CLOUD_RADIUS = 1.766;
const ATMOS_RADIUS = 1.845;
const ORBIT_RING_RADIUS = 1.97;

const MIN_CAMERA_DIST = 4.2;
const MAX_CAMERA_DIST = 9.0;
const DEFAULT_CAMERA_DISTANCE = 6.1;

const TEXTURE_PATHS = {
  atmos: './assets/earth/earth_atmos_2048.jpg',
  normal: './assets/earth/earth_normal_2048.jpg',
  specular: './assets/earth/earth_specular_2048.jpg',
  clouds: './assets/earth/earth_clouds_1024.png',
  lights: './assets/earth/earth_lights_2048.png'
};

// Illustrative city anchors, not verified facility or execution coordinates.
// Unmapped local harnesses are never plotted. Labels may be offset, not geographic pins.
const MAPPED_HARNESSES = [
  {
    id: 'claude',
    name: 'Claude',
    city: 'San Francisco',
    lat: 37.7749,
    lon: -122.4194,
    labelDx: -14,
    labelDy: -10,
    anchorTransform: 'translate(-100%, -100%)',
    fallbackLabelDx: -20,
    fallbackLabelDy: 4,
    anchor: 'end'
  },
  {
    id: 'codex',
    name: 'Codex',
    city: 'San Francisco',
    lat: 37.764,
    lon: -122.411,
    labelDx: 14,
    labelDy: 12,
    anchorTransform: 'translate(0%, 0%)',
    fallbackLabelDx: -22,
    fallbackLabelDy: 24,
    anchor: 'end'
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    city: 'San Francisco',
    lat: 37.791,
    lon: -122.402,
    labelDx: 14,
    labelDy: -12,
    anchorTransform: 'translate(0%, -100%)',
    fallbackLabelDx: -24,
    fallbackLabelDy: -22,
    anchor: 'end'
  },
  {
    id: 'xai',
    name: 'xAI',
    city: 'Memphis',
    lat: 35.1495,
    lon: -90.049,
    labelDx: 0,
    labelDy: -14,
    anchorTransform: 'translate(-50%, -100%)',
    fallbackLabelDx: 14,
    fallbackLabelDy: 42,
    anchor: 'start'
  },
  {
    id: 'gemini',
    name: 'Gemini',
    city: 'London',
    lat: 51.5349,
    lon: -0.1257,
    labelDx: 0,
    labelDy: -14,
    anchorTransform: 'translate(-50%, -100%)',
    fallbackLabelDx: 14,
    fallbackLabelDy: -22,
    anchor: 'start'
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    city: 'Hangzhou',
    lat: 30.2741,
    lon: 120.1551,
    labelDx: 0,
    labelDy: -14,
    anchorTransform: 'translate(-50%, -100%)',
    fallbackLabelDx: 16,
    fallbackLabelDy: -4,
    anchor: 'start'
  }
];

const CAMERA_PRESETS = {
  americas: { lat: 33, lon: -102, dist: DEFAULT_CAMERA_DISTANCE, sunOffsetLon: 92, sunLat: 12 },
  europe: { lat: 48, lon: 6, dist: 5.95, sunOffsetLon: -82, sunLat: 18 },
  asia: { lat: 30, lon: 114, dist: DEFAULT_CAMERA_DISTANCE, sunOffsetLon: 82, sunLat: 16 },
  reset: { lat: 28, lon: -72, dist: DEFAULT_CAMERA_DISTANCE, sunOffsetLon: 86, sunLat: 16 }
};

/**
 * Convert geographic latitude / longitude (degrees) into Three.js SphereGeometry
 * cartesian coordinates. Matches SphereGeometry equirectangular UV orientation:
 * u=0.5 (lon=0) -> +X, lon=-90 -> +Z, lat=+90 -> +Y.
 */
export function latLonToVector3(lat, lon, radius = EARTH_RADIUS) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const y = radius * Math.cos(phi);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  return new THREE.Vector3(x, y, z);
}

function isReducedMotionActive() {
  const docAttr = document.documentElement.getAttribute('data-motion');
  if (docAttr === 'reduced') return true;
  if (docAttr === 'full') return false;
  return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function createEarthSurfaceMaterial(textures, sunDir) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAtmosMap: { value: textures.atmos },
      uNormalMap: { value: textures.normal },
      uSpecularMap: { value: textures.specular },
      uNightMap: { value: textures.lights },
      uSunDir: { value: sunDir.clone() },
      uTexturesReady: { value: 0.0 }
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uAtmosMap;
      uniform sampler2D uNormalMap;
      uniform sampler2D uSpecularMap;
      uniform sampler2D uNightMap;
      uniform vec3 uSunDir;
      uniform float uTexturesReady;

      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 viewDir = normalize(cameraPosition - vWorldPosition);
        vec3 sunDir = normalize(uSunDir);

        // Analytic spherical tangent-bitangent-normal frame (matches equirectangular UVs)
        vec3 poleRef = abs(N.y) < 0.999 ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
        vec3 T = normalize(cross(poleRef, N));
        vec3 B = normalize(cross(N, T));

        vec3 normalSample = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
        normalSample.xy *= 0.62;
        vec3 perturbedN = normalize(T * normalSample.x + B * normalSample.y + N * normalSample.z);

        vec3 dayAlbedo = texture2D(uAtmosMap, vUv).rgb;
        float specMask = texture2D(uSpecularMap, vUv).r;
        vec4 lightsSample = texture2D(uNightMap, vUv);
        vec3 lightsRgb = max(lightsSample.rgb, vec3(lightsSample.a * 0.0));

        // Graceful obsidian-slate fallback base while textures decode
        vec3 baseFallback = vec3(0.04, 0.06, 0.10);
        dayAlbedo = mix(baseFallback, dayAlbedo, uTexturesReady);

        float sunDotMacro = dot(N, sunDir);
        float sunDotDetail = max(dot(perturbedN, sunDir), 0.0);

        float dayFactor = smoothstep(-0.14, 0.22, sunDotMacro);
        float nightMask = 1.0 - smoothstep(-0.14, 0.10, sunDotMacro);

        // Daylight hemisphere with lifted terrain clarity + subtle earthshine ambient
        float dayDiffuse = smoothstep(0.0, 1.0, sunDotDetail);
        vec3 dayColor = dayAlbedo * (0.24 + 1.06 * pow(dayDiffuse, 0.82));
        vec3 nightEarthshine = dayAlbedo * vec3(0.04, 0.055, 0.09);

        // Warm twilight band right along solar terminator
        float twilightBand = exp(-pow(sunDotMacro * 5.0, 2.0)) * (1.0 - dayFactor * 0.45);
        vec3 twilightGlow = vec3(0.82, 0.42, 0.20) * 0.14 * twilightBand;

        // Ocean specular glint restricted to sunlit hemisphere
        vec3 halfVec = normalize(sunDir + viewDir);
        float specIntensity = pow(max(dot(perturbedN, halfVec), 0.0), 34.0) * specMask;
        vec3 oceanGlint = vec3(0.88, 0.94, 1.0) * specIntensity * 0.46 * smoothstep(-0.04, 0.25, sunDotMacro) * uTexturesReady;

        // Night-side city lights tinted warm champagne-gold, cleanly isolated from dark navy floor
        float lightLuma = dot(lightsRgb, vec3(0.299, 0.587, 0.114));
        vec3 cleanLights = lightsRgb * smoothstep(0.04, 0.18, lightLuma);
        vec3 nightLights = vec3(1.0, 0.80, 0.45) * pow(max(cleanLights, vec3(0.0)), vec3(0.85)) * 1.9 * nightMask * uTexturesReady;

        // Delicate pale atmospheric-ice Rayleigh Fresnel rim on surface limb
        float fresnel = pow(1.0 - max(dot(N, viewDir), 0.0), 3.6);
        float sunRim = smoothstep(-0.35, 0.58, sunDotMacro);
        vec3 atmosIce = vec3(0.54, 0.72, 0.90);
        vec3 rimScatter = atmosIce * fresnel * (0.12 + 0.52 * sunRim);

        vec3 color = mix(nightEarthshine, dayColor, dayFactor) + twilightGlow + oceanGlint + nightLights + rimScatter;
        gl_FragColor = vec4(color, 1.0);
      }
    `
  });
}

function createCloudMaterial(cloudsTex, sunDir) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCloudsMap: { value: cloudsTex },
      uSunDir: { value: sunDir.clone() },
      uOpacity: { value: 0.28 }
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;

      void main() {
        vUv = uv;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uCloudsMap;
      uniform vec3 uSunDir;
      uniform float uOpacity;

      varying vec2 vUv;
      varying vec3 vWorldNormal;

      void main() {
        vec4 cloudTex = texture2D(uCloudsMap, vUv);
        float cloudAlpha = cloudTex.a * cloudTex.r;
        float sunDot = dot(normalize(vWorldNormal), normalize(uSunDir));
        float dayLit = smoothstep(-0.18, 0.30, sunDot);
        float twilight = exp(-pow(sunDot * 4.5, 2.0));
        vec3 cloudColor = mix(vec3(0.94, 0.96, 1.0), vec3(0.95, 0.74, 0.56), twilight * 0.45);
        float alpha = cloudAlpha * uOpacity * (0.02 + 0.98 * dayLit);
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(cloudColor, alpha);
      }
    `
  });
}

function createAtmosphereHaloMaterial(sunDir) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: sunDir.clone() }
    },
    side: THREE.BackSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPosition;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 viewDir = normalize(cameraPosition - vWorldPosition);
        // BackSide normal points away from camera at limb grazing angles
        float limb = clamp(0.72 - abs(dot(N, viewDir)), 0.0, 1.0);
        float intensity = pow(limb, 3.1);
        float sunMask = 0.14 + 0.64 * smoothstep(-0.30, 0.58, dot(N, normalize(uSunDir)));
        vec3 atmosIce = vec3(0.54, 0.72, 0.90);
        gl_FragColor = vec4(atmosIce, intensity * sunMask * 0.60);
      }
    `
  });
}

function createStarfield() {
  const starCount = 560;
  const positions = new Float32Array(starCount * 3);
  const colors = new Float32Array(starCount * 3);

  // Deterministic pseudo-random distribution so starfield never flickers on reload
  let seed = 133791;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  for (let i = 0; i < starCount; i++) {
    const u = nextRand();
    const v = nextRand();
    const theta = 2 * Math.PI * u;
    const phi = Math.acos(2 * v - 1);
    const r = 42 + nextRand() * 24;

    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi);
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

    const lum = 0.35 + nextRand() * 0.45;
    const warm = nextRand() > 0.78 ? 0.08 : 0;
    colors[i * 3] = lum + warm;
    colors[i * 3 + 1] = lum;
    colors[i * 3 + 2] = lum + (warm === 0 ? 0.06 : -0.04);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    size: 0.13,
    vertexColors: true,
    transparent: true,
    opacity: 0.65,
    sizeAttenuation: true,
    depthWrite: false
  });

  return new THREE.Points(geo, mat);
}

function buildOrbitalReferenceRing() {
  const segments = 128;
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(t) * ORBIT_RING_RADIUS, 0, Math.sin(t) * ORBIT_RING_RADIUS));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = new THREE.LineBasicMaterial({
    color: 0x9ec5e8,
    transparent: true,
    opacity: 0.16,
    depthWrite: false
  });
  const ring = new THREE.Line(geo, mat);
  ring.rotation.x = -36 * (Math.PI / 180);
  ring.rotation.z = 12 * (Math.PI / 180);
  return ring;
}

class VetaEarthEngine {
  constructor() {
    this.stageEl = document.getElementById('earth-stage');
    this.canvasEl = document.getElementById('earth-webgl-canvas');
    this.markersLayerEl = document.getElementById('earth-markers-layer');
    this.fallbackEl = document.getElementById('earth-fallback');
    this.fallbackPinsEl = document.getElementById('earth-fallback-pins');

    this.mode = 'webgl';
    this.selectedHarness = 'claude';
    this.activePreset = 'americas';
    this.reducedMotion = isReducedMotionActive();
    this.spinEnabled = true;
    this.arcsEnabled = true;
    this.labelsEnabled = true;
    this.texturesLoaded = false;
    this.markersVisibleCount = 0;

    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.controls = null;
    this.earthGroup = null;
    this.earthMesh = null;
    this.earthMaterial = null;
    this.cloudsMesh = null;
    this.cloudsMaterial = null;
    this.atmosMesh = null;
    this.atmosMaterial = null;
    this.orbitRing = null;
    this.selectedArcLine = null;
    this.markerNodes = new Map();
    this.markerButtons = new Map();
    this.fallbackPins = new Map();

    this.sunDir = new THREE.Vector3(0.75, 0.32, 0.58).normalize();
    this.targetSunDir = this.sunDir.clone();

    this.rafId = null;
    this.lastTime = 0;
    this.isUserDragging = false;
    this.userPauseUntil = 0;
    this.flyAnim = null;

    this.raycaster = new THREE.Raycaster();
    this.pointerDownPos = { x: 0, y: 0 };
    this.boundOnResize = () => this.handleResize();
    this.boundAnimate = (t) => this.animate(t);
  }

  init() {
    if (!this.stageEl || !this.canvasEl) return;

    this.buildFallbackSvgPins();

    const webglOk = this.initWebGL();
    if (!webglOk) {
      this.activateFallbackMode(true);
    } else {
      this.activateFallbackMode(false);
    }

    this.bindShellEvents();
    this.syncSelectedHarnessUI(this.selectedHarness);
    this.setPreset(this.activePreset, { immediate: true });
  }

  initWebGL() {
    let gl = null;
    try {
      gl =
        this.canvasEl.getContext('webgl2', { antialias: true, alpha: true, powerPreference: 'high-performance' }) ||
        this.canvasEl.getContext('webgl', { antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      gl = null;
    }
    if (!gl) return false;

    try {
      const width = this.stageEl.clientWidth || window.innerWidth || 1440;
      const height = this.stageEl.clientHeight || window.innerHeight || 900;

      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvasEl,
        context: gl,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance'
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(width, height, false);
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;

      this.scene = new THREE.Scene();
      this.camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 140);
      this.camera.position.copy(latLonToVector3(33, -102, DEFAULT_CAMERA_DISTANCE));

      this.controls = new OrbitControls(this.camera, this.canvasEl);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.06;
      this.controls.enablePan = false;
      this.controls.enableZoom = false;
      this.controls.minDistance = MIN_CAMERA_DIST;
      this.controls.maxDistance = MAX_CAMERA_DIST;
      this.controls.rotateSpeed = 0.55;

      this.controls.addEventListener('start', () => {
        this.isUserDragging = true;
        this.flyAnim = null;
      });
      this.controls.addEventListener('end', () => {
        this.isUserDragging = false;
        this.userPauseUntil = performance.now() + 2400;
      });

      this.canvasEl.addEventListener('wheel', (e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          this.zoomBy(e.deltaY * 0.008);
        }
      }, { passive: false });

      this.canvasEl.addEventListener('pointerdown', (e) => {
        this.pointerDownPos = { x: e.clientX, y: e.clientY };
      });
      this.canvasEl.addEventListener('pointerup', (e) => {
        const dx = e.clientX - this.pointerDownPos.x;
        const dy = e.clientY - this.pointerDownPos.y;
        if (Math.hypot(dx, dy) > 6) return;
        this.pickMarkerAtPointer(e);
      });

      this.scene.add(createStarfield());

      this.earthGroup = new THREE.Group();
      this.scene.add(this.earthGroup);

      const textures = this.loadEarthTextures();
      const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 64, 64);
      this.earthMaterial = createEarthSurfaceMaterial(textures, this.sunDir);
      this.earthMesh = new THREE.Mesh(earthGeo, this.earthMaterial);
      this.earthGroup.add(this.earthMesh);

      const cloudGeo = new THREE.SphereGeometry(CLOUD_RADIUS, 64, 64);
      this.cloudsMaterial = createCloudMaterial(textures.clouds, this.sunDir);
      this.cloudsMesh = new THREE.Mesh(cloudGeo, this.cloudsMaterial);
      this.earthGroup.add(this.cloudsMesh);

      const atmosGeo = new THREE.SphereGeometry(ATMOS_RADIUS, 64, 64);
      this.atmosMaterial = createAtmosphereHaloMaterial(this.sunDir);
      this.atmosMesh = new THREE.Mesh(atmosGeo, this.atmosMaterial);
      this.scene.add(this.atmosMesh);

      this.orbitRing = buildOrbitalReferenceRing();
      this.earthGroup.add(this.orbitRing);

      this.buildGlobeMarkers();
      this.updateIllustrativeArc();

      window.addEventListener('resize', this.boundOnResize, { passive: true });
      this.lastTime = performance.now();
      this.startLoop();
      return true;
    } catch (err) {
      console.warn('VetaOS Earth WebGL init failed; falling back to 2D SVG.', err);
      return false;
    }
  }

  loadEarthTextures() {
    let loadedCount = 0;
    const totalCount = 5;
    const manager = new THREE.LoadingManager();
    manager.onLoad = () => {
      this.texturesLoaded = true;
      if (this.earthMaterial) {
        this.earthMaterial.uniforms.uTexturesReady.value = 1.0;
      }
      this.renderOnce();
    };

    const loader = new THREE.TextureLoader(manager);
    const loadTex = (url, isSrgb) => {
      const tex = loader.load(
        url,
        () => {
          loadedCount += 1;
          if (loadedCount >= totalCount) {
            this.texturesLoaded = true;
            if (this.earthMaterial) {
              this.earthMaterial.uniforms.uTexturesReady.value = 1.0;
            }
          }
          this.renderOnce();
        },
        undefined,
        () => {
          loadedCount += 1;
        }
      );
      tex.colorSpace = isSrgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tex.anisotropy = Math.min(4, this.renderer ? this.renderer.capabilities.getMaxAnisotropy() : 1);
      return tex;
    };

    return {
      atmos: loadTex(TEXTURE_PATHS.atmos, true),
      normal: loadTex(TEXTURE_PATHS.normal, false),
      specular: loadTex(TEXTURE_PATHS.specular, false),
      clouds: loadTex(TEXTURE_PATHS.clouds, true),
      lights: loadTex(TEXTURE_PATHS.lights, true)
    };
  }

  buildGlobeMarkers() {
    if (!this.earthGroup || !this.markersLayerEl) return;
    this.markersLayerEl.innerHTML = '';

    const stemMat = new THREE.MeshBasicMaterial({ color: 0x9ec5e8, transparent: true, opacity: 0.72 });
    const beaconGeo = new THREE.SphereGeometry(0.025, 16, 16);
    const hitGeo = new THREE.SphereGeometry(0.105, 12, 12);
    const ringGeo = new THREE.RingGeometry(0.036, 0.048, 24);
    const up = new THREE.Vector3(0, 0, 1);

    MAPPED_HARNESSES.forEach((h) => {
      const surfacePos = latLonToVector3(h.lat, h.lon, EARTH_RADIUS + 0.005);
      const tipPos = latLonToVector3(h.lat, h.lon, EARTH_RADIUS + 0.046);
      const normal = surfacePos.clone().normalize();

      const group = new THREE.Group();

      const stemGeo = new THREE.BufferGeometry().setFromPoints([surfacePos, tipPos]);
      const stemLine = new THREE.Line(stemGeo, stemMat.clone());

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0x9ec5e8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.75
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.position.copy(surfacePos.clone().addScaledVector(normal, 0.004));
      ringMesh.quaternion.setFromUnitVectors(up, normal);

      const beaconMat = new THREE.MeshBasicMaterial({ color: 0x9ec5e8 });
      const beaconMesh = new THREE.Mesh(beaconGeo, beaconMat);
      beaconMesh.position.copy(tipPos);

      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.copy(tipPos);
      hitMesh.userData = { harnessId: h.id };

      group.add(stemLine, ringMesh, beaconMesh, hitMesh);
      this.earthGroup.add(group);

      this.markerNodes.set(h.id, {
        harness: h,
        group,
        tipLocal: tipPos,
        normalLocal: normal,
        beaconMesh,
        beaconMat,
        ringMesh,
        ringMat,
        stemLine,
        hitMesh
      });

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'earth-marker-btn';
      btn.setAttribute('data-marker-id', h.id);
      btn.setAttribute('aria-label', `${h.name} — ${h.city}, illustrative city anchor`);

      const dot = document.createElement('span');
      dot.className = 'earth-marker-dot';
      dot.setAttribute('aria-hidden', 'true');

      const label = document.createElement('span');
      label.className = 'earth-marker-name';
      label.textContent = h.name;

      const city = document.createElement('span');
      city.className = 'earth-marker-city';
      city.textContent = `${h.city} · illustrative`;

      btn.append(dot, label, city);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.selectHarness(h.id, { syncShell: true });
      });
      this.markersLayerEl.appendChild(btn);
      this.markerButtons.set(h.id, btn);
    });
  }

  buildFallbackSvgPins() {
    if (!this.fallbackPinsEl) return;
    this.fallbackPinsEl.innerHTML = '';
    const svgNS = 'http://www.w3.org/2000/svg';

    MAPPED_HARNESSES.forEach((h) => {
      const latRad = (h.lat * Math.PI) / 180;
      const cx = 220 + (h.lon / 180) * 124 * Math.cos(latRad * 0.45);
      const cy = 220 - (h.lat / 90) * 124;
      const labelX = cx + h.fallbackLabelDx;
      const labelY = cy + h.fallbackLabelDy;

      const g = document.createElementNS(svgNS, 'g');
      g.setAttribute('class', 'earth-fallback-pin');
      g.setAttribute('data-fallback-pin', h.id);
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.setAttribute('aria-label', `Select ${h.name}: illustrative ${h.city} city anchor`);

      const leader = document.createElementNS(svgNS, 'line');
      leader.setAttribute('class', 'earth-fallback-pin-leader');
      leader.setAttribute('x1', cx.toFixed(1));
      leader.setAttribute('y1', cy.toFixed(1));
      leader.setAttribute('x2', (labelX + (h.anchor === 'end' ? 4 : -4)).toFixed(1));
      leader.setAttribute('y2', (labelY - 3).toFixed(1));

      const ring = document.createElementNS(svgNS, 'circle');
      ring.setAttribute('class', 'earth-fallback-pin-ring');
      ring.setAttribute('cx', cx.toFixed(1));
      ring.setAttribute('cy', cy.toFixed(1));
      ring.setAttribute('r', '7');

      const dot = document.createElementNS(svgNS, 'circle');
      dot.setAttribute('class', 'earth-fallback-pin-dot');
      dot.setAttribute('cx', cx.toFixed(1));
      dot.setAttribute('cy', cy.toFixed(1));
      dot.setAttribute('r', '3.2');

      const label = document.createElementNS(svgNS, 'text');
      label.setAttribute('class', 'earth-fallback-pin-label');
      label.setAttribute('x', labelX.toFixed(1));
      label.setAttribute('y', labelY.toFixed(1));
      label.setAttribute('text-anchor', h.anchor || 'start');
      label.textContent = `${h.name} (illustrative)`;

      const handlePick = () => this.selectHarness(h.id, { syncShell: true });
      g.addEventListener('click', handlePick);
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          handlePick();
        }
      });

      g.append(leader, ring, dot, label);
      this.fallbackPinsEl.appendChild(g);
      this.fallbackPins.set(h.id, g);
    });
  }

  updateIllustrativeArc() {
    if (!this.earthGroup) return;
    if (this.selectedArcLine) {
      this.earthGroup.remove(this.selectedArcLine);
      this.selectedArcLine.geometry.dispose();
      this.selectedArcLine.material.dispose();
      this.selectedArcLine = null;
    }

    const node = this.markerNodes.get(this.selectedHarness);
    if (!node || !this.arcsEnabled) return; // Unmapped local harnesses or hidden arcs get zero arc

    const start = node.tipLocal.clone();
    // Connect selected surface pin smoothly to nearest point on the orbital reference ring
    const ringWorldPoints = this.orbitRing.geometry.attributes.position;
    let nearest = new THREE.Vector3();
    let bestDist = Infinity;
    const temp = new THREE.Vector3();
    for (let i = 0; i < ringWorldPoints.count; i += 4) {
      temp.fromBufferAttribute(ringWorldPoints, i).applyEuler(this.orbitRing.rotation);
      const d = temp.distanceToSquared(start);
      if (d < bestDist) {
        bestDist = d;
        nearest.copy(temp);
      }
    }

    const mid = start
      .clone()
      .add(nearest)
      .multiplyScalar(0.5)
      .add(new THREE.Vector3(0, 0.16, 0))
      .normalize()
      .multiplyScalar(ORBIT_RING_RADIUS + 0.18);
    const curve = new THREE.QuadraticBezierCurve3(start, mid, nearest);
    const arcGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(40));
    const arcMat = new THREE.LineBasicMaterial({
      color: 0xe6b86a,
      transparent: true,
      opacity: 0.78,
      depthWrite: false
    });
    this.selectedArcLine = new THREE.Line(arcGeo, arcMat);
    this.earthGroup.add(this.selectedArcLine);
  }

  pickMarkerAtPointer(event) {
    if (!this.camera || this.mode !== 'webgl') return;
    const rect = this.canvasEl.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(pointer, this.camera);
    const hitTargets = [];
    this.markerNodes.forEach((n) => hitTargets.push(n.hitMesh));
    const hits = this.raycaster.intersectObjects(hitTargets, false);
    if (hits.length > 0) {
      const id = hits[0].object.userData.harnessId;
      if (id) {
        this.selectHarness(id, { syncShell: true });
      }
    }
  }

  syncSelectedHarnessUI(harnessId) {
    this.selectedHarness = harnessId;

    this.markerNodes.forEach((node, id) => {
      const isSelected = id === harnessId;
      node.beaconMat.color.setHex(isSelected ? 0xe6b86a : 0x9ec5e8);
      node.beaconMesh.scale.setScalar(isSelected ? 1.32 : 1.0);
      node.ringMat.color.setHex(isSelected ? 0xe6b86a : 0x9ec5e8);
      node.ringMat.opacity = isSelected ? 0.96 : 0.65;
      node.ringMesh.scale.setScalar(isSelected ? 1.25 : 1.0);
      node.stemLine.material.color.setHex(isSelected ? 0xe6b86a : 0x9ec5e8);
    });

    this.markerButtons.forEach((btn, id) => {
      btn.classList.toggle('is-selected', id === harnessId);
    });

    this.fallbackPins.forEach((pinEl, id) => {
      pinEl.classList.toggle('is-selected', id === harnessId);
    });

    this.updateIllustrativeArc();
  }

  selectHarness(harnessId, options = {}) {
    const { syncShell = false, immediate = false } = options;

    if (syncShell && window.VetaV3Shell && typeof window.VetaV3Shell.selectHarness === 'function') {
      const currentShell = window.VetaV3Shell.getState ? window.VetaV3Shell.getState() : null;
      if (!currentShell || currentShell.selectedHarnessId !== harnessId) {
        window.VetaV3Shell.selectHarness(harnessId);
        return;
      }
    }

    this.syncSelectedHarnessUI(harnessId);

    const mapped = MAPPED_HARNESSES.find((h) => h.id === harnessId);
    if (mapped && this.mode === 'webgl') {
      const targetDist = Math.min(Math.max(this.camera.position.length(), 5.8), DEFAULT_CAMERA_DISTANCE);
      this.flyToLatLon(mapped.lat, mapped.lon, targetDist, {
        sunOffsetLon: 82,
        sunLat: 16,
        immediate
      });
    }
    this.renderOnce();
  }

  setPreset(presetName, options = {}) {
    const preset = CAMERA_PRESETS[presetName];
    if (!preset) return;
    this.activePreset = presetName;

    if (window.VetaV3Shell && typeof window.VetaV3Shell.syncViewpoint === 'function') {
      window.VetaV3Shell.syncViewpoint(presetName);
    }

    if (this.mode === 'webgl') {
      this.flyToLatLon(preset.lat, preset.lon, preset.dist, {
        sunOffsetLon: preset.sunOffsetLon,
        sunLat: preset.sunLat,
        immediate: Boolean(options.immediate)
      });
    }
    this.renderOnce();
  }

  flyToLatLon(lat, lon, dist, opts = {}) {
    if (!this.camera || !this.earthGroup) return;
    const rotY = this.earthGroup.rotation.y;
    const targetLocal = latLonToVector3(lat, lon, dist);
    const targetWorld = targetLocal.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY);

    const sunLon = lon + (opts.sunOffsetLon ?? 46);
    const sunLat = opts.sunLat ?? 20;
    const sunWorld = latLonToVector3(sunLat, sunLon, 1.0).applyAxisAngle(new THREE.Vector3(0, 1, 0), rotY).normalize();

    if (this.reducedMotion || opts.immediate) {
      this.flyAnim = null;
      this.camera.position.copy(targetWorld);
      this.camera.lookAt(0, 0, 0);
      this.sunDir.copy(sunWorld);
      this.targetSunDir.copy(sunWorld);
      this.applySunUniforms();
      if (this.controls) this.controls.update();
      this.updateProjectedMarkers();
      return;
    }

    this.flyAnim = {
      startTime: performance.now(),
      duration: 720,
      fromDir: this.camera.position.clone().normalize(),
      toDir: targetWorld.clone().normalize(),
      fromDist: this.camera.position.length(),
      toDist: dist,
      fromSun: this.sunDir.clone(),
      toSun: sunWorld
    };
  }

  zoomBy(delta) {
    if (!this.camera || this.mode !== 'webgl') return;
    const currentDist = this.camera.position.length();
    const nextDist = Math.max(MIN_CAMERA_DIST, Math.min(MAX_CAMERA_DIST, currentDist + delta));
    this.camera.position.setLength(nextDist);
    if (this.controls) this.controls.update();
    this.updateProjectedMarkers();
    this.renderOnce();
  }

  applySunUniforms() {
    if (this.earthMaterial) this.earthMaterial.uniforms.uSunDir.value.copy(this.sunDir);
    if (this.cloudsMaterial) this.cloudsMaterial.uniforms.uSunDir.value.copy(this.sunDir);
    if (this.atmosMaterial) this.atmosMaterial.uniforms.uSunDir.value.copy(this.sunDir);
  }

  updateProjectedMarkers() {
    if (!this.camera || !this.earthGroup || !this.markersLayerEl || this.mode !== 'webgl') {
      this.markersVisibleCount = this.mode === 'fallback' ? MAPPED_HARNESSES.length : 0;
      return;
    }

    const width = this.stageEl.clientWidth || window.innerWidth;
    const height = this.stageEl.clientHeight || window.innerHeight;
    let visibleCount = 0;

    this.earthGroup.updateMatrixWorld(true);
    const camPos = this.camera.position;

    this.markerNodes.forEach((node, id) => {
      const btn = this.markerButtons.get(id);
      if (!btn) return;

      const worldPos = node.tipLocal.clone().applyMatrix4(this.earthGroup.matrixWorld);
      const worldNormal = node.normalLocal.clone().transformDirection(this.earthGroup.matrixWorld).normalize();
      const toCam = camPos.clone().sub(worldPos).normalize();
      const facing = worldNormal.dot(toCam);

      if (facing <= 0.10) {
        btn.style.display = 'none';
        node.beaconMesh.visible = false;
        node.ringMesh.visible = false;
        node.stemLine.visible = false;
        return;
      }

      const projected = worldPos.clone().project(this.camera);
      if (projected.z > 1) {
        btn.style.display = 'none';
        return;
      }

      const x = (projected.x * 0.5 + 0.5) * width + node.harness.labelDx;
      const y = (-projected.y * 0.5 + 0.5) * height + node.harness.labelDy;
      const anchorTransform = node.harness.anchorTransform || 'translate(-50%, -100%)';

      btn.style.display = 'inline-flex';
      btn.style.opacity = String(Math.min(1, (facing - 0.10) / 0.22).toFixed(2));
      btn.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) ${anchorTransform}`;

      node.beaconMesh.visible = true;
      node.ringMesh.visible = true;
      node.stemLine.visible = true;
      visibleCount += 1;
    });

    this.markersVisibleCount = visibleCount;
  }

  setReducedMotion(enabled, options = {}) {
    const next = Boolean(enabled);
    this.reducedMotion = next;
    if (next && this.flyAnim) {
      this.camera.position.copy(this.flyAnim.toDir).multiplyScalar(this.flyAnim.toDist);
      this.sunDir.copy(this.flyAnim.toSun);
      this.applySunUniforms();
      this.flyAnim = null;
    }
    if (options.syncShell !== false && window.VetaV3Shell && typeof window.VetaV3Shell.setReducedMotion === 'function') {
      const docReduced = document.documentElement.getAttribute('data-motion') === 'reduced';
      if (docReduced !== next) {
        window.VetaV3Shell.setReducedMotion(next);
      }
    }
    this.renderOnce();
  }

  activateFallbackMode(enable) {
    this.mode = enable ? 'fallback' : 'webgl';
    if (this.canvasEl) this.canvasEl.hidden = Boolean(enable);
    if (this.markersLayerEl) this.markersLayerEl.hidden = Boolean(enable);
    if (this.fallbackEl) this.fallbackEl.hidden = !enable;

    if (enable) {
      this.stopLoop();
      this.markersVisibleCount = MAPPED_HARNESSES.length;
    } else if (this.renderer) {
      this.handleResize();
      this.startLoop();
    }
  }

  simulateWebGLFallback(enable = true) {
    this.activateFallbackMode(Boolean(enable));
    return this.getState();
  }

  handleResize() {
    if (!this.renderer || !this.camera || !this.stageEl) return;
    const width = this.stageEl.clientWidth || window.innerWidth;
    const height = this.stageEl.clientHeight || window.innerHeight;
    if (!width || !height) return;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
    this.updateProjectedMarkers();
    this.renderOnce();
  }

  startLoop() {
    if (this.rafId !== null) return;
    this.lastTime = performance.now();
    this.rafId = window.requestAnimationFrame(this.boundAnimate);
  }

  stopLoop() {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  renderOnce() {
    if (this.mode !== 'webgl' || !this.renderer || !this.scene || !this.camera) return;
    if (this.controls) this.controls.update();
    this.updateProjectedMarkers();
    this.renderer.render(this.scene, this.camera);
  }

  animate(now) {
    if (this.mode !== 'webgl') {
      this.rafId = null;
      return;
    }

    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;

    // Camera fly-to tween
    if (this.flyAnim) {
      const elapsed = now - this.flyAnim.startTime;
      const t = Math.min(elapsed / this.flyAnim.duration, 1);
      const ease = 1 - Math.pow(1 - t, 3);

      const dir = new THREE.Vector3().copy(this.flyAnim.fromDir).lerp(this.flyAnim.toDir, ease).normalize();
      const dist = this.flyAnim.fromDist + (this.flyAnim.toDist - this.flyAnim.fromDist) * ease;
      this.camera.position.copy(dir).multiplyScalar(dist);
      this.camera.lookAt(0, 0, 0);

      this.sunDir.copy(this.flyAnim.fromSun).lerp(this.flyAnim.toSun, ease).normalize();
      this.applySunUniforms();

      if (t >= 1) {
        this.flyAnim = null;
      }
    } else if (this.spinEnabled && !this.reducedMotion && !this.isUserDragging && now > this.userPauseUntil) {
      // Calm, meditative Earth + cloud rotation — strictly halted when reducedMotion or Spin off
      if (this.earthGroup) {
        this.earthGroup.rotation.y += dt * 0.024;
      }
      if (this.cloudsMesh) {
        this.cloudsMesh.rotation.y += dt * 0.011;
      }
    }

    if (this.controls) this.controls.update();
    this.updateProjectedMarkers();
    this.renderer.render(this.scene, this.camera);
    this.rafId = window.requestAnimationFrame(this.boundAnimate);
  }

  getState() {
    let cameraAzimuth = 0;
    let cameraElevation = 0;
    if (this.camera) {
      const sph = new THREE.Spherical().setFromVector3(this.camera.position);
      cameraAzimuth = Math.round(((sph.theta * 180) / Math.PI) * 100) / 100;
      cameraElevation = Math.round((90 - (sph.phi * 180) / Math.PI) * 100) / 100;
    }

    return {
      mode: this.mode,
      selectedHarness: this.selectedHarness,
      activePreset: this.activePreset,
      reducedMotion: this.reducedMotion,
      cameraAzimuth,
      cameraElevation,
      markersVisible: this.markersVisibleCount,
      texturesLoaded: this.texturesLoaded
    };
  }

  bindShellEvents() {
    window.addEventListener('veta:harness-select', (e) => {
      const id = e.detail?.harness?.id;
      if (id) {
        this.selectHarness(id, { syncShell: false });
      }
    });

    window.addEventListener('veta:viewpoint-change', (e) => {
      const viewpoint = e.detail?.viewpoint;
      if (viewpoint) {
        this.setPreset(viewpoint);
      }
    });

    window.addEventListener('veta:globe-zoom', (e) => {
      const delta = Number(e.detail?.delta || 0);
      if (delta !== 0) this.zoomBy(delta);
    });

    window.addEventListener('veta:motion-change', (e) => {
      this.setReducedMotion(Boolean(e.detail?.reduced), { syncShell: false });
    });

    window.addEventListener('veta:globe-spin-change', (e) => {
      this.spinEnabled = Boolean(e.detail?.enabled);
      this.renderOnce();
    });

    window.addEventListener('veta:globe-arcs-change', (e) => {
      this.arcsEnabled = Boolean(e.detail?.enabled);
      if (this.orbitRing) this.orbitRing.visible = this.arcsEnabled;
      this.updateIllustrativeArc();
      this.renderOnce();
    });

    window.addEventListener('veta:globe-labels-change', (e) => {
      this.labelsEnabled = Boolean(e.detail?.enabled);
      if (this.markersLayerEl && this.mode === 'webgl') {
        this.markersLayerEl.hidden = !this.labelsEnabled;
      }
      if (this.fallbackPinsEl) {
        this.fallbackPinsEl.querySelectorAll('.earth-fallback-pin-label').forEach((el) => {
          el.style.display = this.labelsEnabled ? '' : 'none';
        });
      }
    });

    window.addEventListener('veta:tab-change', () => {
      this.handleResize();
    });
  }
}

function bootstrapEarthEngine() {
  const engine = new VetaEarthEngine();
  engine.init();

  window.__vetaEngine = {
    setPreset: (presetName) => engine.setPreset(presetName),
    selectHarness: (harnessId) => engine.selectHarness(harnessId, { syncShell: true }),
    getState: () => engine.getState(),
    setReducedMotion: (enabled) => engine.setReducedMotion(Boolean(enabled), { syncShell: true }),
    simulateWebGLFallback: (enable) => engine.simulateWebGLFallback(enable)
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapEarthEngine);
} else {
  bootstrapEarthEngine();
}
