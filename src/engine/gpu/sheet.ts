import { FORMATS, type Layouts } from './pipelines';

type Name =
  | 'color'
  | 'normal'
  | 'depth'
  | 'rough'
  | 'open'
  | 'picture'
  | 'sum'
  | 'through'
  | 'hidden'
  | 'mask'
  | 'maskDepth'
  | 'maskSum'
  | 'signDepth'
  | 'front'
  | 'frontNormal'
  | 'frontDepth'
  | 'frontRough'
  | 'frontOpen'
  // What glass reflects, takes away and bends, and the picture with it.
  | 'shine'
  | 'tint'
  | 'bend'
  | 'glazed'
  | 'glassDepth'
  // Half as large as the picture.
  | 'mist'
  // Lines that shine, to be laid over the finished picture.
  | 'flow'
  // The picture as it is through a lens.
  | 'lensed'
  // What spreads from what shines, each half as large as the one before it.
  | `glow${1 | 2 | 3 | 4 | 5 | 6 | 7}`
  // These hold nothing, for shaders that ask for one of the above when there is none.
  | 'none'
  | 'noDepth'
  // The depths of the whole picture, if this is a part of it.
  | 'whole';

const FORMAT: Record<Name, GPUTextureFormat> = {
  color: FORMATS.color,
  normal: FORMATS.normal,
  depth: FORMATS.depth,
  rough: FORMATS.open,
  open: FORMATS.open,
  picture: FORMATS.color,
  sum: FORMATS.sum,
  through: FORMATS.sum,
  hidden: FORMATS.open,
  mask: FORMATS.color,
  maskDepth: FORMATS.depth,
  maskSum: FORMATS.sum,
  signDepth: FORMATS.depth,
  front: FORMATS.open,
  frontNormal: FORMATS.normal,
  frontDepth: FORMATS.depth,
  frontRough: FORMATS.open,
  frontOpen: FORMATS.open,
  shine: FORMATS.sum,
  tint: FORMATS.color,
  bend: FORMATS.normal,
  glazed: FORMATS.color,
  glassDepth: FORMATS.depth,
  mist: FORMATS.sum,
  flow: FORMATS.sum,
  lensed: FORMATS.color,
  glow1: FORMATS.sum,
  glow2: FORMATS.sum,
  glow3: FORMATS.sum,
  glow4: FORMATS.sum,
  glow5: FORMATS.sum,
  glow6: FORMATS.sum,
  glow7: FORMATS.sum,
  none: FORMATS.open,
  noDepth: FORMATS.depth,
  whole: FORMATS.depth,
};

/** The textures behind one picture. Those for rarer things are made when they are first needed. */
export class Sheet {
  private readonly textures = new Map<Name, GPUTexture>();
  private readonly views = new Map<Name, GPUTextureView>();
  private readonly groups = new Map<string, GPUBindGroup>();
  /** How many pictures the average is made of so far, and how many masks. */
  pictures = 0;
  masks = 0;

  constructor(
    private readonly device: GPUDevice,
    private readonly layouts: Layouts,
    readonly width: number,
    readonly height: number,
    whole?: GPUTextureView,
  ) {
    if (whole) this.views.set('whole', whole);
  }

  view(name: Name): GPUTextureView {
    let view = this.views.get(name);
    if (!view) {
      const texture = this.device.createTexture({
        label: name,
        size: this.sizeOf(name),
        format: FORMAT[name],
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this.textures.set(name, texture);
      this.views.set(name, (view = texture.createView()));
    }
    return view;
  }

  private sizeOf(name: Name): [number, number] {
    if (name === 'none' || name === 'noDepth' || name === 'whole') return [1, 1];
    const halved = name === 'mist' ? 2 : name.startsWith('glow') ? 2 ** Number(name.slice(4)) : 1;
    return [Math.ceil(this.width / halved), Math.ceil(this.height / halved)];
  }

  /** This texture, for a shader that reads between its pixels. */
  readSoftly(name: Name, smoothly: GPUSampler): GPUBindGroup {
    const key = `soft ${name}`;
    let group = this.groups.get(key);
    if (!group) {
      group = this.device.createBindGroup({
        layout: this.layouts.soft,
        entries: [
          { binding: 0, resource: this.view(name) },
          { binding: 1, resource: smoothly },
        ],
      });
      this.groups.set(key, group);
    }
    return group;
  }

  /** These textures, as a shader reads them. */
  read(
    layout: 'left' | 'depth' | 'one' | 'around' | 'over' | 'glaze' | 'lens' | 'overMist',
    ...names: Name[]
  ): GPUBindGroup {
    const key = `${layout} ${names.join(' ')}`;
    let group = this.groups.get(key);
    if (!group) {
      group = this.device.createBindGroup({
        layout: this.layouts[layout],
        entries: names.map((name, binding) => ({ binding, resource: this.view(name) })),
      });
      this.groups.set(key, group);
    }
    return group;
  }

  dispose(): void {
    for (const texture of this.textures.values()) texture.destroy();
  }
}
