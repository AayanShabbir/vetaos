/* The few parts of the vendored three.js that the avatar uses. The repo has no @types/three. */

export interface Disposable {
  dispose: () => void;
}
export interface Uniform {
  value: unknown;
}
export type Uniforms = Record<string, Uniform>;
export interface Vec3 {
  x: number;
  y: number;
  z: number;
  set: (x: number, y: number, z: number) => Vec3;
}
export interface Geometry extends Disposable {
  setAttribute: (name: string, attribute: unknown) => Geometry;
  setIndex: (index: unknown) => Geometry;
  setDrawRange: (start: number, count: number) => void;
  instanceCount: number;
}
export interface MeshLike extends Node3D {
  geometry: Geometry;
}
export interface Node3D {
  add: (...items: Node3D[]) => Node3D;
  position: Vec3;
  visible: boolean;
  frustumCulled: boolean;
  renderOrder: number;
}
export interface Camera extends Node3D {
  aspect: number;
  near: number;
  far: number;
  fov: number;
  updateProjectionMatrix: () => void;
  lookAt: (x: number, y: number, z: number) => void;
}
export interface Target extends Disposable {
  samples: number;
  texture: Disposable;
  setSize: (w: number, h: number) => void;
}
export interface Renderer extends Disposable {
  autoClear: boolean;
  setPixelRatio: (ratio: number) => void;
  setSize: (w: number, h: number, style?: boolean) => void;
  setRenderTarget: (target: Target | null) => void;
  setClearColor: (color: unknown, alpha?: number) => void;
  clear: () => void;
  render: (scene: Node3D, camera: Camera) => void;
  getContext: () => WebGL2RenderingContext;
  info: { autoReset: boolean; reset: () => void; render: { calls: number; triangles: number } };
}
export interface ThreeLike {
  WebGLRenderer: new (options: Record<string, unknown>) => Renderer;
  WebGLRenderTarget: new (w: number, h: number, options?: Record<string, unknown>) => Target;
  Scene: new () => Node3D;
  PerspectiveCamera: new (fov: number, aspect: number, near: number, far: number) => Camera;
  BufferGeometry: new () => Geometry;
  InstancedBufferGeometry: new () => Geometry;
  BufferAttribute: new (array: ArrayBufferView, size: number, normalized?: boolean) => unknown;
  InstancedBufferAttribute: new (array: ArrayBufferView, size: number, normalized?: boolean) => unknown;
  RawShaderMaterial: new (options: Record<string, unknown>) => Disposable & { uniforms: Uniforms };
  Mesh: new (geometry: Geometry, material: Disposable) => MeshLike;
  DataTexture: new (
    data: ArrayBufferView,
    w: number,
    h: number,
    format: unknown,
    type: unknown,
  ) => Disposable & { needsUpdate: boolean };
  Color: new (color: string) => { r: number; g: number; b: number };
  Vector3: new (x?: number, y?: number, z?: number) => Vec3;
  GLSL3: unknown;
  HalfFloatType: unknown;
  UnsignedByteType: unknown;
  UnsignedInt101111Type: unknown;
  RGBAFormat: unknown;
  RGBFormat: unknown;
  LinearFilter: unknown;
  NoBlending: unknown;
  NormalBlending: unknown;
  AdditiveBlending: unknown;
  DoubleSide: unknown;
}
