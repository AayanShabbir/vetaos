/** Only the parts of the vendored three.js (r185) that the reactor uses. The repo has no three.js types. */

export interface Disposable {
  dispose(): void;
}
export interface Attribute {
  needsUpdate: boolean;
}
export interface Geometry extends Disposable {
  setAttribute(name: string, attribute: Attribute): unknown;
  setIndex(attribute: Attribute): unknown;
  instanceCount?: number;
}
export interface Uniform {
  value: unknown;
}
export interface Material extends Disposable {
  uniforms: Record<string, Uniform>;
}
export interface Object3D {
  add(child: Object3D): unknown;
  visible: boolean;
  frustumCulled: boolean;
  renderOrder: number;
  rotation: { set(x: number, y: number, z: number): unknown };
  position: { set(x: number, y: number, z: number): unknown };
}
export interface Mesh extends Object3D {
  material: Material;
}
export interface Camera extends Object3D {
  fov: number;
  updateProjectionMatrix(): void;
  setViewOffset(
    fullWidth: number,
    fullHeight: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ): void;
  clearViewOffset(): void;
}
export interface Texture extends Disposable {
  needsUpdate: boolean;
  anisotropy: number;
  wrapS: unknown;
  format: unknown;
  minFilter: unknown;
  magFilter: unknown;
  generateMipmaps: boolean;
  flipY: boolean;
}
export interface Target extends Disposable {
  texture: Texture;
  viewport: { set(x: number, y: number, width: number, height: number): unknown };
  setSize(width: number, height: number): void;
}
export interface Renderer extends Disposable {
  autoClear: boolean;
  info: {
    autoReset: boolean;
    reset(): void;
    render: { calls: number; triangles: number };
    memory: { geometries: number; textures: number };
    programs: unknown[] | null;
  };
  capabilities: { getMaxAnisotropy(): number };
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, style: boolean): void;
  setClearColor(color: number, alpha: number): void;
  setRenderTarget(target: Target | null): void;
  clear(): void;
  render(scene: Object3D, camera: Object3D): void;
}

export interface ReactorThree {
  WebGLRenderer: new (options: Record<string, unknown>) => Renderer;
  WebGLRenderTarget: new (
    width: number,
    height: number,
    options: Record<string, unknown>,
  ) => Target;
  Scene: new () => Object3D;
  Group: new () => Object3D;
  Mesh: new (geometry: Geometry, material: Material) => Mesh;
  PerspectiveCamera: new (fov: number, aspect: number, near: number, far: number) => Camera;
  BufferGeometry: new () => Geometry;
  InstancedBufferGeometry: new () => Geometry;
  BufferAttribute: new (array: Float32Array | Uint32Array, size: number) => Attribute;
  InstancedBufferAttribute: new (array: Float32Array, size: number) => Attribute;
  RawShaderMaterial: new (options: Record<string, unknown>) => Material;
  DataTexture: new (
    data: Uint16Array,
    width: number,
    height: number,
    format: unknown,
    type: unknown,
  ) => Texture;
  CanvasTexture: new (canvas: HTMLCanvasElement) => Texture;
  DataUtils: { toHalfFloat(value: number): number };
  GLSL3: unknown;
  HalfFloatType: unknown;
  RGBAFormat: unknown;
  RGFormat: unknown;
  RedFormat: unknown;
  LinearFilter: unknown;
  LinearMipmapLinearFilter: unknown;
  RepeatWrapping: unknown;
  CustomBlending: unknown;
  NoBlending: unknown;
  AddEquation: unknown;
  OneFactor: unknown;
  ZeroFactor: unknown;
  OneMinusSrcAlphaFactor: unknown;
}
