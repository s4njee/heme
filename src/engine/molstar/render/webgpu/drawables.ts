import type { GraphicsRenderObject } from 'molstar/lib/mol-gl/render-object';
import type { CylindersValues } from 'molstar/lib/mol-gl/renderable/cylinders';
import type { LinesValues } from 'molstar/lib/mol-gl/renderable/lines';
import type { MeshValues } from 'molstar/lib/mol-gl/renderable/mesh';
import type { PointsValues } from 'molstar/lib/mol-gl/renderable/points';
import type { SpheresValues } from 'molstar/lib/mol-gl/renderable/spheres';
import type { TextValues } from 'molstar/lib/mol-gl/renderable/text';
import type { ValueCell } from 'molstar/lib/mol-util/value-cell';
import type { Atlas, Column, Drawable, Finish, Kind, Per } from '../../../gpu/drawable';
import { WORDS } from '../../../gpu/drawable';
import { Fading, Gliding } from '../../../gpu/glide';
import { foldNormal } from './normals';

/**
 * Mol* works out where everything goes and keeps it in arrays for WebGL. These classes hand the
 * same arrays to our own renderer, repacked where WebGPU can do with less.
 */

/** Something that is worked out from Mol*'s arrays, again whenever one of them is replaced. */
class Derived<T extends ArrayBufferView> implements Column<T> {
  private count = 0;
  private seen: unknown[] = [];

  constructor(
    private readonly cells: readonly ValueCell<unknown>[],
    readonly read: () => T,
  ) {}

  /** Mol* puts a new reference into a cell each time that it changes what is in there. */
  get version(): number {
    const now = this.cells.map((cell) => cell.ref);
    if (now.some((ref, i) => ref !== this.seen[i])) {
      this.seen = now;
      this.count++;
    }
    return this.count;
  }
}

type AnyValues = SpheresValues &
  CylindersValues &
  MeshValues &
  LinesValues &
  PointsValues &
  TextValues;

const KINDS: readonly string[] = [
  'spheres',
  'cylinders',
  'mesh',
  'lines',
  'points',
  'text',
] satisfies Kind[];

const PER: Readonly<Record<string, Per>> = {
  uniform: 'all',
  instance: 'instance',
  group: 'group',
  groupInstance: 'groupInstance',
  vertex: 'vertex',
  vertexInstance: 'vertexInstance',
};

/** How many of Mol*'s indices make one of ours. */
const INDICES = { spheres: 6, cylinders: 12, mesh: 1, lines: 6, points: 1, text: 1 } as const;

const NO_COLOR = [0, 0, 0, 0] as const;

/** One of Mol*'s render objects as our renderer sees it. It follows whatever Mol* changes. */
export class MolstarDrawable implements Drawable {
  readonly kind: Kind;
  readonly shape: Gliding;
  readonly fade: Fading;
  readonly indices: Column<Uint32Array> | null;
  readonly places: Column<Float32Array>;
  private readonly values: AnyValues;
  private readonly allColors: Column<Uint32Array>;
  private readonly allSizes: Column<Float32Array> | null;
  private readonly allMarks: Column<Uint8Array>;
  private readonly allClearness: Column<Uint8Array>;
  private readonly allGlow: Column<Uint8Array>;

  /** Null for what we can't draw, which nothing in Heme makes. */
  static from(object: GraphicsRenderObject): MolstarDrawable | null {
    if (KINDS.includes(object.type)) return new MolstarDrawable(object);
    console.warn(`Heme’s own renderer can’t draw a “${object.type}”.`);
    return null;
  }

  private constructor(readonly object: GraphicsRenderObject) {
    this.kind = object.type as Kind;
    const v = object.values as unknown as AnyValues;
    this.values = v;
    this.shape = new Gliding(this.kind, this.shapeOf(this.kind));
    const indexed = this.kind === 'mesh' || this.kind === 'text';
    this.indices = indexed
      ? new Derived([v.elements, v.drawCount], () => v.elements.ref.value.subarray(0, this.count))
      : null;
    this.places = new Derived([v.aTransform, v.aInstance, v.instanceCount], () =>
      this.readPlaces(),
    );
    this.allColors = new Derived([v.tColor, v.dColorType, v.uGroupCount, v.instanceCount], () =>
      this.readColors(),
    );
    this.allSizes =
      'tSize' in v
        ? new Derived([v.tSize, v.dSizeType, v.uGroupCount, v.instanceCount], () =>
            this.readSizes(),
          )
        : null;
    this.allMarks = new Derived([v.tMarker, v.uGroupCount, v.instanceCount], () =>
      this.perGroup(v.tMarker.ref.value.array, v.dMarkerType.ref.value),
    );
    this.allClearness = new Derived([v.tTransparency, v.uGroupCount, v.instanceCount], () =>
      this.perGroup(v.tTransparency.ref.value.array, v.dTransparencyType.ref.value),
    );
    this.fade = new Fading(
      () => this.givenClearness,
      () => this.groups * this.instances,
    );
    this.allGlow = new Derived([v.tEmissive, v.uGroupCount, v.instanceCount], () =>
      this.perGroup(v.tEmissive.ref.value.array, v.dEmissiveType.ref.value),
    );
  }

  get id(): number {
    return this.object.id;
  }
  get visible(): boolean {
    return this.object.state.visible;
  }
  get pickable(): boolean {
    return this.object.state.pickable;
  }
  get count(): number {
    return Math.floor(this.values.drawCount.ref.value / INDICES[this.kind]);
  }
  get vertices(): number {
    return this.values.uVertexCount.ref.value;
  }
  get instances(): number {
    return this.values.instanceCount.ref.value;
  }
  get groups(): number {
    return this.values.uGroupCount.ref.value;
  }
  get colorPer(): Per {
    return PER[this.values.dColorType.ref.value] ?? 'all';
  }
  get colors(): Column<Uint32Array> | null {
    return this.colorPer === 'all' ? null : this.allColors;
  }
  get twoColors(): boolean {
    return this.kind === 'cylinders' && this.values.dDualColor.ref.value;
  }
  get sizePer(): Per {
    return this.allSizes ? (PER[this.values.dSizeType.ref.value] ?? 'all') : 'all';
  }
  get sizes(): Column<Float32Array> | null {
    return this.sizePer === 'all' ? null : this.allSizes;
  }
  /** Mol* has -1 here for looking into the array. */
  get mark(): number {
    return Math.max(0, this.values.uMarker.ref.value);
  }
  get marks(): Column<Uint8Array> | null {
    const { uMarker, markerAverage } = this.values;
    return uMarker.ref.value < 0 && markerAverage.ref.value > 0 ? this.allMarks : null;
  }
  get clearness(): Column<Uint8Array> | null {
    return this.fade.column;
  }
  private get givenClearness(): Column<Uint8Array> | null {
    const { dTransparency, transparencyAverage } = this.values;
    return dTransparency.ref.value && transparencyAverage.ref.value > 0 ? this.allClearness : null;
  }
  get glow(): Column<Uint8Array> | null {
    const { dEmissive, emissiveAverage } = this.values;
    return dEmissive.ref.value && emissiveAverage.ref.value > 0 ? this.allGlow : null;
  }
  get leastClear(): number {
    const { alpha } = this.finish;
    const { transparencyMin } = this.values;
    const least = this.clearness ? transparencyMin.ref.value : 0;
    return Math.min(alpha < 1 ? 1 - alpha : 1, least > 0 ? least : 1);
  }
  get mixedGroups(): boolean {
    return this.kind === 'mesh' && this.values.dVaryingGroup.ref.value;
  }
  get atlasVersion(): number {
    return this.kind === 'text' ? this.values.tFont.ref.version : 0;
  }

  /** Mol*'s has room for hundreds of letters, and most texts need a few. */
  get atlas(): Atlas | null {
    if (this.kind !== 'text') return null;
    const { array, width, height } = this.values.tFont.ref.value as unknown as {
      array: Uint8Array;
      width: number;
      height: number;
    };
    const at = this.values.aTexCoord.ref.value;
    let last = 0;
    // 10 stands for the plate behind the letters.
    for (let i = 1; i < this.vertices * 2; i += 2) if (at[i]! <= 1) last = Math.max(last, at[i]!);
    const used = Math.min(height, Math.ceil(last * height) + 1);
    return { pixels: array, width, height: used, fullHeight: height };
  }

  get finish(): Finish {
    const { kind } = this;
    const v = this.values;
    const flat = kind === 'text' || kind === 'lines' || kind === 'points';
    const { alphaFactor } = this.object.state;
    const text = kind === 'text';
    const [r, g, b] = triple(v.uColor.ref.value);
    return {
      color: [r, g, b],
      alpha: Math.max(0, Math.min(1, v.alpha.ref.value * alphaFactor)),
      roughness: v.uRoughness.ref.value,
      solid: (kind === 'spheres' || kind === 'cylinders') && v.dSolidInterior.ref.value,
      // A mirror image of a shape is inside out.
      twoSided: kind === 'mesh' && (v.uDoubleSided.ref.value || v.hasReflection.ref.value),
      unlit: flat || v.dIgnoreLight.ref.value,
      cel: !flat && v.dCelShaded.ref.value,
      interior: flat ? NO_COLOR : (v.uInteriorColor.ref.value as unknown as Finish['interior']),
      size: this.allSizes ? v.uSize.ref.value : 1,
      sizeFactor: this.allSizes ? v.uSizeFactor.ref.value : 1,
      shrinks:
        (kind === 'lines' && v.dLineSizeAttenuation.ref.value) ||
        (kind === 'points' && v.dPointSizeAttenuation.ref.value),
      round: kind === 'points' && v.dPointStyle.ref.value !== 'square',
      flat: kind === 'mesh' && v.dFlatShaded.ref.value,
      flipped: kind === 'mesh' && v.dFlipSided.ref.value,
      border: text ? [...triple(v.uBorderColor.ref.value), v.uBorderWidth.ref.value] : NO_COLOR,
      board: text
        ? [...triple(v.uBackgroundColor.ref.value), v.uBackgroundOpacity.ref.value]
        : NO_COLOR,
      offset: text ? [v.uOffsetX.ref.value, v.uOffsetY.ref.value, v.uOffsetZ.ref.value] : [0, 0, 0],
    };
  }

  // ── Repacking ────────────────────────────────────────────────────────────

  private shapeOf(kind: Kind): Column<Float32Array> {
    const v = this.values;
    const pack = (count: number, write: (out: Float32Array, at: number, i: number) => void) => {
      const words = WORDS[kind];
      const out = new Float32Array(count * words);
      for (let i = 0; i < count; i++) write(out, i * words, i);
      return out;
    };
    const copy = (out: Float32Array, at: number, from: Float32Array, i: number, count: number) => {
      for (let k = 0; k < count; k++) out[at + k] = from[i * count + k]!;
    };
    switch (kind) {
      case 'spheres':
        return new Derived([v.tPositionGroup, v.drawCount], () =>
          (v.tPositionGroup.ref.value.array as Float32Array).subarray(0, this.count * 4),
        );
      case 'cylinders':
        return new Derived(
          [v.aStart, v.aEnd, v.aGroup, v.aScale, v.aCap, v.aColorMode, v.drawCount],
          () => {
            const [start, end, group] = [v.aStart.ref.value, v.aEnd.ref.value, v.aGroup.ref.value];
            const [scale, cap, mode] = [
              v.aScale.ref.value,
              v.aCap.ref.value,
              v.aColorMode.ref.value,
            ];
            // Mol* has everything six times, once for each corner.
            return pack(this.count, (out, at, i) => {
              const j = i * 6;
              copy(out, at, start, j, 3);
              copy(out, at + 3, end, j, 3);
              out[at + 6] = group[j]!;
              out[at + 7] = scale[j]!;
              out[at + 8] = cap[j]!;
              out[at + 9] = mode[j]!;
            });
          },
        );
      case 'mesh':
        return new Derived([v.aPosition, v.aNormal, v.aGroup, v.uVertexCount], () => {
          const [place, normal] = [v.aPosition.ref.value, v.aNormal.ref.value];
          const group = v.aGroup.ref.value;
          const out = pack(this.vertices, (out, at, i) => {
            copy(out, at, place, i, 3);
            out[at + 3] = group[i]!;
          });
          const whole = new Uint32Array(out.buffer);
          for (let i = 0; i < this.vertices; i++) {
            const k = i * 3;
            whole[i * 5 + 4] = foldNormal(normal[k]!, normal[k + 1]!, normal[k + 2]!);
          }
          return out;
        });
      case 'lines':
        return new Derived([v.aStart, v.aEnd, v.aGroup, v.drawCount], () => {
          const [start, end, group] = [v.aStart.ref.value, v.aEnd.ref.value, v.aGroup.ref.value];
          return pack(this.count, (out, at, i) => {
            copy(out, at, start, i * 4, 3);
            copy(out, at + 3, end, i * 4, 3);
            out[at + 6] = group[i * 4]!;
          });
        });
      case 'points':
        return new Derived([v.aPosition, v.aGroup, v.drawCount], () => {
          const [place, group] = [v.aPosition.ref.value, v.aGroup.ref.value];
          return pack(this.count, (out, at, i) => {
            copy(out, at, place, i, 3);
            out[at + 3] = group[i]!;
          });
        });
      case 'text':
        return new Derived([v.aPosition, v.aMapping, v.aDepth, v.aGroup, v.aTexCoord], () => {
          const [place, aside] = [v.aPosition.ref.value, v.aMapping.ref.value];
          const [depth, group] = [v.aDepth.ref.value, v.aGroup.ref.value];
          const letter = v.aTexCoord.ref.value;
          return pack(this.vertices, (out, at, i) => {
            copy(out, at, place, i, 3);
            copy(out, at + 3, aside, i, 2);
            out[at + 5] = depth[i]!;
            out[at + 6] = group[i]!;
            copy(out, at + 7, letter, i, 2);
          });
        });
    }
  }

  /** Mol* sorts instances by where they are, but colours and marks go by their number. */
  private readPlaces(): Float32Array {
    const { aTransform, aInstance } = this.values;
    const [from, order] = [aTransform.ref.value, aInstance.ref.value];
    const out = new Float32Array(this.instances * 16);
    for (let i = 0; i < this.instances; i++) {
      out.set(from.subarray(i * 16, i * 16 + 16), order[i]! * 16);
    }
    return out;
  }

  /** How many entries there are if each belongs to one of these. */
  private entries(per: Per): number {
    const { instances, groups, vertices } = this;
    if (per === 'instance') return instances;
    if (per === 'group') return groups;
    if (per === 'groupInstance') return groups * instances;
    if (per === 'vertex') return vertices;
    return per === 'vertexInstance' ? vertices * instances : 1;
  }

  private readColors(): Uint32Array {
    const { array } = this.values.tColor.ref.value;
    const wanted = this.entries(this.colorPer) * (this.twoColors ? 2 : 1);
    const count = Math.min(wanted, Math.floor(array.length / 3));
    const out = new Uint32Array(count);
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      out[i] = array[j]! | (array[j + 1]! << 8) | (array[j + 2]! << 16);
    }
    return out;
  }

  private readSizes(): Float32Array {
    const { array } = this.values.tSize.ref.value;
    const count = Math.min(this.entries(this.sizePer), Math.floor(array.length / 3));
    const out = new Float32Array(count);
    // Mol* packs sizes as whole numbers of hundredths, the way `unpackRGBToInt` reads them.
    for (let i = 0, j = 0; i < count; i++, j += 3) {
      out[i] = (array[j]! * 65536 + array[j + 1]! * 256 + array[j + 2]! - 1) / 100;
    }
    return out;
  }

  private perGroup(from: Uint8Array, type: string): Uint8Array {
    const { groups, instances } = this;
    if (type !== 'instance') return from.subarray(0, groups * instances);
    const out = new Uint8Array(groups * instances);
    for (let i = 0; i < instances; i++) out.fill(from[i]!, i * groups, (i + 1) * groups);
    return out;
  }
}

const triple = (of: ArrayLike<number>) => [of[0]!, of[1]!, of[2]!] as const;
