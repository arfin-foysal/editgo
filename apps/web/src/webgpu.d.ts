// Minimal strict WebGPU ambient declarations for TS without extra dev dependencies
interface GPUAdapter {
  requestDevice(): Promise<GPUDevice>;
}
interface GPU {
  requestAdapter(options?: { powerPreference?: 'low-power' | 'high-performance' }): Promise<GPUAdapter | null>;
  getPreferredCanvasFormat(): string;
}
interface Navigator {
  readonly gpu?: GPU;
}
interface GPUDevice {
  readonly queue: GPUQueue;
  createShaderModule(desc: { code: string }): unknown;
  createRenderPipeline(desc: unknown): GPURenderPipeline;
  createSampler(desc: unknown): unknown;
  createBuffer(desc: { size: number; usage: number }): GPUBuffer;
  importExternalTexture(desc: { source: VideoFrame }): unknown;
  createBindGroup(desc: unknown): unknown;
  createCommandEncoder(): GPUCommandEncoder;
  destroy(): void;
}
interface GPUQueue {
  writeBuffer(buffer: GPUBuffer, offset: number, data: ArrayBufferView): void;
  submit(commandBuffers: unknown[]): void;
}
interface GPURenderPipeline {
  getBindGroupLayout(index: number): unknown;
}
interface GPUBuffer {
  destroy(): void;
}
interface GPUCommandEncoder {
  beginRenderPass(desc: unknown): GPURenderPassEncoder;
  finish(): unknown;
}
interface GPURenderPassEncoder {
  setPipeline(pipeline: GPURenderPipeline): void;
  setBindGroup(index: number, bindGroup: unknown): void;
  draw(vertexCount: number): void;
  end(): void;
}
interface GPUCanvasContext {
  configure(desc: { device: GPUDevice; format: string; alphaMode?: 'opaque' | 'premultiplied' }): void;
  getCurrentTexture(): { createView(): unknown };
}

declare const GPUBufferUsage: {
  readonly UNIFORM: number;
  readonly COPY_DST: number;
};
