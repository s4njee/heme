// TypeScript's own library has WebGPU's types, but not yet its constants.
declare const GPUBufferUsage: Readonly<
  Record<'MAP_READ' | 'COPY_SRC' | 'COPY_DST' | 'INDEX' | 'UNIFORM' | 'STORAGE', number>
>;
declare const GPUTextureUsage: Readonly<
  Record<'COPY_SRC' | 'COPY_DST' | 'TEXTURE_BINDING' | 'RENDER_ATTACHMENT', number>
>;
declare const GPUShaderStage: Readonly<Record<'VERTEX' | 'FRAGMENT', number>>;
declare const GPUMapMode: Readonly<Record<'READ', number>>;
