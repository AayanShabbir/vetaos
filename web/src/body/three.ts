// The vendored ESM build has no declarations. Keep its boundary local.
type Resource = { dispose(): void };
type Geometry = Resource & {
  setAttribute(name: string, attribute: unknown): void;
  setIndex(index: unknown): void;
};
type Node3D = { frustumCulled: boolean; renderOrder: number; geometry: Geometry };
type Scene = { add(node: Node3D): void };
type Target = Resource & { texture: unknown; setSize(w: number, h: number): void };
export type Three = {
  WebGLRenderer: new (options: {
    canvas: HTMLCanvasElement;
    context: WebGL2RenderingContext;
  }) => Resource & {
    setSize(w: number, h: number, css: boolean): void;
    setRenderTarget(target: Target | null): void;
    setClearAlpha(alpha: number): void;
    forceContextLoss(): void;
    render(scene: Scene, camera: unknown): void;
    info: { autoReset: boolean; reset(): void; render: { calls: number; triangles: number } };
  };
  WebGLRenderTarget: new (w: number, h: number, opts?: { depthBuffer: boolean }) => Target;
  BufferGeometry: new () => Geometry;
  BufferAttribute: new (data: ArrayBufferView, count: number, normalized?: boolean) => unknown;
  PlaneGeometry: new (w: number, h: number) => Geometry;
  ShaderMaterial: new (props: Record<string, unknown>) => Resource;
  Mesh: new (geo: Geometry, material: Resource) => Node3D;
  Scene: new () => Scene;
  Camera: new () => unknown;
  BackSide: number;
  AdditiveBlending: number;
};
