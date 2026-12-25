/** The few parts of the vendored three.js r185 this scene uses. The repo has no type package for it. */
export interface Uniform {
  value: unknown;
}
export interface Disposable {
  dispose(): void;
}
export interface Material extends Disposable {
  uniforms: Record<string, Uniform>;
}
export interface Geometry extends Disposable {
  setAttribute(name: string, attribute: unknown): void;
  setIndex(attribute: unknown): void;
}
export interface Object3D {
  visible: boolean;
  frustumCulled: boolean;
  geometry: Geometry;
  add(child: Object3D): void;
}
export interface Matrix4 {
  elements: number[];
}
export interface Camera {
  fov: number;
  aspect: number;
  position: { set(x: number, y: number, z: number): void };
  matrixWorldInverse: Matrix4;
  projectionMatrix: Matrix4;
  lookAt(x: number, y: number, z: number): void;
  updateProjectionMatrix(): void;
  updateMatrixWorld(): void;
}
export interface Texture extends Disposable {
  generateMipmaps: boolean;
  minFilter: unknown;
  magFilter: unknown;
  anisotropy: number;
  needsUpdate: boolean;
}
export interface Renderer extends Disposable {
  info: { render: { calls: number; triangles: number; points: number } };
  setPixelRatio(ratio: number): void;
  setSize(width: number, height: number, style: boolean): void;
  render(scene: Object3D, camera: unknown): void;
  getContext(): WebGL2RenderingContext;
}
export interface ThreeLike {
  WebGLRenderer: new (options: Record<string, unknown>) => Renderer;
  Scene: new () => Object3D;
  PerspectiveCamera: new (fov: number, aspect: number, near: number, far: number) => Camera;
  BufferGeometry: new () => Geometry;
  BufferAttribute: new (array: ArrayBufferView, size: number, normalized?: boolean) => unknown;
  DataTexture: new (data: ArrayBufferView, width: number, height: number) => Texture;
  RawShaderMaterial: new (options: Record<string, unknown>) => Material;
  Mesh: new (geometry: Geometry, material: Material) => Object3D;
  GLSL3: unknown;
  LinearFilter: unknown;
  LinearMipmapLinearFilter: unknown;
}
