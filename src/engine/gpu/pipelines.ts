import type { Kind } from './drawable';
import { GLAZE, GLOW } from './shaders/arts';
import { LENS } from './shaders/lens';
import { FLOW } from './shaders/flow';
import { MIST, OVER_MIST } from './shaders/mist';
import { FRAME, SCREEN } from './shaders/common';
import { codeFor, type Pass, TEXT } from './shaders/passes';
import { BLUR, COPY, OCCLUSION, OVER, PRESENT, SHADE } from './shaders/screen';

export const FORMATS = {
  color: 'rgba8unorm',
  normal: 'rg16float',
  depth: 'depth32float',
  open: 'r8unorm',
  sum: 'rgba16float',
  id: 'rg32uint',
} as const satisfies Record<string, GPUTextureFormat>;

type Shape = Exclude<Kind, 'text'>;
const SHAPES: readonly Shape[] = ['spheres', 'cylinders', 'mesh', 'lines', 'points'];
const PASSES: readonly Pass[] = ['solid', 'clear', 'front', 'mark', 'id', 'shadow'];

const ADD: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'one' },
  alpha: { srcFactor: 'one', dstFactor: 'one' },
};
const LET_THROUGH: GPUBlendState = {
  color: { srcFactor: 'zero', dstFactor: 'one-minus-src' },
  alpha: { srcFactor: 'zero', dstFactor: 'one-minus-src' },
};
/** For colours that are multiplied with their opacity already. */
const COVER: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
  alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
};
/** Every layer of glass takes some away. */
const TINT: GPUBlendState = {
  color: { srcFactor: 'zero', dstFactor: 'src' },
  alpha: { srcFactor: 'zero', dstFactor: 'one' },
};
/** The brighter one of two. */
const BRIGHTER: GPUBlendState = {
  color: { operation: 'max', srcFactor: 'one', dstFactor: 'one' },
  alpha: { operation: 'max', srcFactor: 'one', dstFactor: 'one' },
};
const AVERAGE: GPUBlendState = {
  color: { srcFactor: 'constant', dstFactor: 'one-minus-constant' },
  alpha: { srcFactor: 'constant', dstFactor: 'one-minus-constant' },
};

const TARGETS: Record<Pass, GPUColorTargetState[]> = {
  solid: [{ format: FORMATS.color }, { format: FORMATS.normal }],
  clear: [
    { format: FORMATS.sum, blend: ADD },
    { format: FORMATS.open, blend: LET_THROUGH },
  ],
  front: [{ format: FORMATS.open }, { format: FORMATS.normal }],
  mark: [{ format: FORMATS.color }],
  id: [{ format: FORMATS.id }],
  shadow: [],
  glass: [
    { format: FORMATS.sum, blend: ADD },
    { format: FORMATS.color, blend: TINT },
    { format: FORMATS.normal, blend: ADD },
  ],
  plain: [{ format: FORMATS.color }],
};

export interface Layouts {
  readonly frame: GPUBindGroupLayout;
  readonly thing: GPUBindGroupLayout;
  readonly letters: GPUBindGroupLayout;
  /** Colours, normals and depths of the first pass, and the depths of the whole picture. */
  readonly left: GPUBindGroupLayout;
  readonly depth: GPUBindGroupLayout;
  readonly one: GPUBindGroupLayout;
  /** One that is read between its pixels. */
  readonly soft: GPUBindGroupLayout;
  /** The depths of what is solid and of what isn't, and how opaque the latter is. */
  readonly around: GPUBindGroupLayout;
  readonly over: GPUBindGroupLayout;
  readonly glaze: GPUBindGroupLayout;
  /** A picture, with the depths of what is solid and of what isn't. */
  readonly lens: GPUBindGroupLayout;
  readonly lamps: GPUBindGroupLayout;
  /** A cloud: its numbers and its samples. */
  readonly mist: GPUBindGroupLayout;
  /** The picture of the mist, and the depths of what is solid. */
  readonly overMist: GPUBindGroupLayout;
  /** Lines that shine: their numbers and their points. */
  readonly flow: GPUBindGroupLayout;
  readonly present: GPUBindGroupLayout;
}

export interface Pipelines {
  readonly layouts: Layouts;
  readonly things: ReadonlyMap<string, GPURenderPipeline>;
  readonly text: GPURenderPipeline;
  readonly occlusion: GPURenderPipeline;
  /** The same, where things that can be seen through count too. */
  readonly veiledOcclusion: GPURenderPipeline;
  readonly blur: GPURenderPipeline;
  readonly shade: GPURenderPipeline;
  readonly over: GPURenderPipeline;
  readonly glaze: GPURenderPipeline;
  readonly mist: GPURenderPipeline;
  readonly overMist: GPURenderPipeline;
  readonly flow: GPURenderPipeline;
  readonly lens: GPURenderPipeline;
  readonly shining: GPURenderPipeline;
  /** The same, on top of what is there. */
  readonly shiningToo: GPURenderPipeline;
  readonly smaller: GPURenderPipeline;
  readonly larger: GPURenderPipeline;
  readonly average: GPURenderPipeline;
  readonly present: GPURenderPipeline;
  /** The same, for pictures that aren't on the page. */
  readonly develop: GPURenderPipeline;
}

/** `mixed` is for meshes whose triangles have corners in different groups. */
export const nameOf = (kind: Kind, pass: Pass, mixed = false) =>
  `${kind} ${pass}${mixed ? ' mixed' : ''}`;

function layoutsFor(device: GPUDevice): Layouts {
  const { VERTEX, FRAGMENT } = GPUShaderStage;
  const picture = (binding: number, sampleType: GPUTextureSampleType = 'unfilterable-float') => ({
    binding,
    visibility: FRAGMENT,
    texture: { sampleType },
  });
  const layout = (label: string, entries: GPUBindGroupLayoutEntry[]) =>
    device.createBindGroupLayout({ label, entries });
  const both = VERTEX | FRAGMENT;
  return {
    frame: layout('frame', [{ binding: 0, visibility: both, buffer: { type: 'uniform' } }]),
    thing: layout('thing', [
      { binding: 0, visibility: both, buffer: { type: 'uniform' } },
      ...Array.from({ length: 8 }, (_, i) => ({
        binding: i + 1,
        visibility: both,
        buffer: { type: 'read-only-storage' as const },
      })),
    ]),
    letters: layout('letters', [
      { ...picture(0, 'float'), visibility: both },
      { binding: 1, visibility: FRAGMENT, sampler: {} },
    ]),
    left: layout('left', [picture(0), picture(1), picture(2, 'depth'), picture(3, 'depth')]),
    depth: layout('depth', [picture(0, 'depth')]),
    one: layout('one', [picture(0)]),
    soft: layout('soft', [picture(0, 'float'), { binding: 1, visibility: FRAGMENT, sampler: {} }]),
    around: layout('around', [picture(0, 'depth'), picture(1, 'depth'), picture(2)]),
    over: layout('over', [
      picture(0),
      picture(1),
      picture(2, 'depth'),
      picture(3, 'depth'),
      picture(4),
      picture(5),
    ]),
    glaze: layout('glaze', [picture(0), picture(1), picture(2), picture(3)]),
    lens: layout('lens', [picture(0), picture(1, 'depth'), picture(2, 'depth')]),
    lamps: layout('lamps', [
      { binding: 0, visibility: FRAGMENT, buffer: { type: 'uniform' } },
      {
        binding: 1,
        visibility: FRAGMENT,
        texture: { sampleType: 'depth', viewDimension: '2d-array' },
      },
      { binding: 2, visibility: FRAGMENT, sampler: { type: 'comparison' } },
    ]),
    mist: layout('mist', [
      { binding: 0, visibility: FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
      { binding: 2, visibility: FRAGMENT, sampler: {} },
    ]),
    overMist: layout('overMist', [picture(0), picture(1, 'depth')]),
    flow: layout('flow', [
      { binding: 0, visibility: both, buffer: { type: 'uniform' } },
      { binding: 1, visibility: VERTEX, buffer: { type: 'read-only-storage' } },
    ]),
    present: layout('present', [
      { binding: 0, visibility: FRAGMENT, buffer: { type: 'uniform' } },
      picture(1, 'float'),
      picture(2),
      { binding: 3, visibility: FRAGMENT, sampler: {} },
      picture(4, 'float'),
      picture(5, 'float'),
    ]),
  };
}

export async function createPipelines(
  device: GPUDevice,
  screen: GPUTextureFormat,
): Promise<Pipelines> {
  const layouts = layoutsFor(device);
  const things = new Map<string, GPURenderPipeline>();

  const make = async (
    label: string,
    code: string,
    groups: readonly GPUBindGroupLayout[],
    entry: { vertex: string; fragment: string; constants?: Record<string, number> },
    targets: GPUColorTargetState[],
    depth?: { write: boolean },
  ) => {
    const module = device.createShaderModule({ label, code });
    return device.createRenderPipelineAsync({
      label,
      layout: device.createPipelineLayout({ bindGroupLayouts: [...groups] }),
      vertex: { module, entryPoint: entry.vertex },
      fragment: { module, entryPoint: entry.fragment, targets, constants: entry.constants ?? {} },
      primitive: { topology: 'triangle-list' },
      ...(depth && {
        depthStencil: {
          format: FORMATS.depth,
          depthCompare: 'greater',
          depthWriteEnabled: depth.write,
        },
      }),
    });
  };

  const { frame, thing, letters, left, one, around, lamps } = layouts;
  const thingFor = async (kind: Shape, pass: Pass, mixed: boolean) => {
    const name = nameOf(kind, pass, mixed);
    const more = { mark: layouts.depth, front: layouts.depth, clear: lamps, glass: lamps } as const;
    const groups = [
      ...[frame, thing],
      ...(pass in more ? [more[pass as keyof typeof more]] : []),
      ...(pass === 'glass' ? [layouts.depth] : []),
    ];
    const entry = { vertex: mixed ? 'vertexPulled' : 'vertex', fragment: pass };
    const depth = { write: pass !== 'clear' && pass !== 'glass' };
    things.set(name, await make(name, codeFor(kind, pass), groups, entry, TARGETS[pass], depth));
  };
  const onScreen = (
    name: string,
    code: string,
    groups: GPUBindGroupLayout[],
    target: GPUColorTargetState,
    constants: Record<string, number> = {},
  ) => make(name, code, groups, { vertex: 'screen', fragment: name, constants }, [target]);

  const [
    text,
    occlusion,
    veiledOcclusion,
    blur,
    shade,
    over,
    glaze,
    mist,
    overMist,
    flow,
    lens,
    shining,
    shiningToo,
    smaller,
    larger,
    average,
    present,
    develop,
  ] = await Promise.all([
    make(
      'text',
      TEXT,
      [frame, thing, letters],
      { vertex: 'vertex', fragment: 'write' },
      [{ format: FORMATS.color, blend: COVER }],
      { write: true },
    ),
    onScreen('occlusion', OCCLUSION, [frame, left, around], { format: FORMATS.open }),
    onScreen(
      'occlusion',
      OCCLUSION,
      [frame, left, around],
      { format: FORMATS.open },
      { veiled: 1 },
    ),
    onScreen('blur', BLUR, [frame, left, one], { format: FORMATS.open }),
    onScreen('shade', SHADE, [frame, left, one, lamps], { format: FORMATS.color }),
    onScreen('over', OVER, [frame, layouts.over], { format: FORMATS.color, blend: COVER }),
    onScreen('glaze', GLAZE(FRAME, SCREEN), [frame, layouts.glaze], { format: FORMATS.color }),
    onScreen('mistAlong', MIST, [frame, layouts.mist, lamps, layouts.depth], {
      format: FORMATS.sum,
      blend: COVER,
    }),
    onScreen('overMist', OVER_MIST, [frame, layouts.overMist], {
      format: FORMATS.color,
      blend: COVER,
    }),
    make('flow', FLOW, [frame, layouts.flow, around], { vertex: 'along', fragment: 'flowing' }, [
      { format: FORMATS.sum, blend: BRIGHTER },
    ]),
    onScreen('lens', LENS, [frame, layouts.lens], { format: FORMATS.color }),
    onScreen('shining', GLOW(SCREEN), [layouts.soft], { format: FORMATS.sum }),
    onScreen('shining', GLOW(SCREEN), [layouts.soft], { format: FORMATS.sum, blend: ADD }),
    onScreen('smaller', GLOW(SCREEN), [layouts.soft], { format: FORMATS.sum }),
    onScreen('larger', GLOW(SCREEN), [layouts.soft], { format: FORMATS.sum, blend: ADD }),
    onScreen('copy', COPY, [one], { format: FORMATS.sum, blend: AVERAGE }),
    onScreen('present', PRESENT, [layouts.present], { format: screen }),
    onScreen('present', PRESENT, [layouts.present], { format: FORMATS.color }),
    ...SHAPES.flatMap((kind) => PASSES.map((pass) => thingFor(kind, pass, false))),
    ...(['mark', 'id'] as const).map((pass) => thingFor('mesh', pass, true)),
    thingFor('mesh', 'plain', false),
    thingFor('mesh', 'glass', false),
  ] as const);
  return {
    layouts,
    things,
    text,
    occlusion,
    veiledOcclusion,
    blur,
    shade,
    over,
    glaze,
    mist,
    overMist,
    flow,
    lens,
    shining,
    shiningToo,
    smaller,
    larger,
    average,
    present,
    develop,
  };
}
