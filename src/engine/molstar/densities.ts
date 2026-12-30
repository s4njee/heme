import { Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import {
  type DensityChange,
  type DensityStyle,
  type DensitySummary,
  EngineError,
  type MapKind,
  type MoleculePalette,
  type Rgb,
} from '../types';
import {
  type Contour,
  type ContourJob,
  type DensityMap,
  levelAt,
  levelFrom,
  levelOf,
  readMaps,
  valuesAt,
} from './structure/density';
import { LOWEST, type MistCells, type MistJob } from './structure/mist';
import type { MistWanted } from './render/stage';

/** One map as it is drawn. */
interface DensitySet {
  readonly name: string;
  readonly enabled: boolean;
  /** Of the structure that it belongs to. */
  readonly object: number;
  readonly entry: string;
  readonly map: DensityMap;
  /** Three numbers for each atom that it was asked for, in the coordinates of the file. */
  readonly atoms: Float32Array;
  readonly level: number;
  readonly usualLevel: number;
  readonly radius: number | null;
  readonly style: DensityStyle;
}

export type SavedDensities = readonly DensitySet[];

interface Subject {
  readonly id: number;
  readonly name: string;
  readonly enabled: boolean;
  /** Where it was moved to, if it was. */
  readonly place: Mat4 | null;
}

interface Tools {
  objects(): readonly Subject[];
  contour(job: ContourJob): Promise<Contour>;
  /** Returns a reference to what was drawn. */
  draw(contour: Contour, place: Mat4 | null, color: Rgb): Promise<string>;
  discard(ref: string): Promise<void>;
  /** Null where mist can't be drawn. */
  readonly mist: ((job: MistJob) => Promise<MistCells | null>) | null;
  setMists(mists: readonly MistWanted[]): void;
}

/** In σ. A cryo-EM map without a recommended level starts higher, as most of its box is empty. */
const USUAL: Readonly<Record<MapKind, number>> = { '2fo-fc': 1, 'fo-fc': 3, em: 5 };
/** Below this share of its spread, a map has lost most of its detail. */
const FLATTENED = 0.2;
const RANGES = {
  '2fo-fc': { low: 0.5, high: 5, step: 0.1 },
  'fo-fc': { low: 2, high: 8, step: 0.1 },
} as const;
/** More numbers than this, six for each line or three for each triangle, would stall the view. */
const MOST = 6_000_000;

/** The density maps that were downloaded, and what is drawn of them (E14-S1, S3). */
export class Densities {
  private sets: readonly DensitySet[] = [];
  /** What is on screen, by everything that it depends on. */
  private readonly shapes = new Map<string, string>();
  /** The same for mist, which may turn out to hold nothing. */
  private readonly mists = new Map<string, MistWanted | null>();
  private readonly numbers = new WeakMap<DensityMap, number>();
  private lastNumber = 0;
  /** Done once everything is drawn as it should be. */
  private drawing: Promise<void> = Promise.resolve();

  constructor(
    private readonly tools: Tools,
    private readonly palette: MoleculePalette,
  ) {}

  save(): SavedDensities {
    return this.sets;
  }

  restore(saved: SavedDensities): void {
    this.sets = saved;
  }

  /** Look as they did, without bringing back what is gone or taking away what is new. */
  recall(saved: SavedDensities): void {
    this.sets = this.sets.map((now) => {
      const then = saved.find(({ name }) => name === now.name);
      if (!then) return { ...now, enabled: false };
      const { enabled, level, radius, style } = then;
      return then.map === now.map
        ? { ...now, enabled, level, radius, style }
        : { ...now, enabled, style };
    });
  }

  /** Whether some map is shown as a whole, which can reach far beyond the atoms. */
  isWide(): boolean {
    const on = new Set(this.tools.objects().flatMap((one) => (one.enabled ? [one.id] : [])));
    return this.sets.some((one) => one.enabled && one.radius === null && on.has(one.object));
  }

  called(name: string): string | undefined {
    return this.find(name)?.name;
  }

  names(): readonly string[] {
    return this.sets.map(({ name }) => name);
  }

  remove(name: string): void {
    this.sets = this.sets.filter((one) => !isCalled(one, name));
  }

  /** Forget the maps of an object that is gone. */
  forget(object: number): void {
    this.sets = this.sets.filter((one) => one.object !== object);
  }

  rename(name: string, to: string): void {
    this.sets = this.sets.map((one) => (isCalled(one, name) ? { ...one, name: to } : one));
  }

  enable(name: string, enabled: boolean): void {
    this.sets = this.sets.map((one) => (isCalled(one, name) ? { ...one, enabled } : one));
  }

  /** Take a download in, in place of maps with the same names. */
  async add(
    name: string,
    data: Uint8Array<ArrayBuffer>,
    about: Pick<DensitySet, 'object' | 'entry' | 'atoms' | 'radius' | 'style'>,
    levels: { readonly level: number | undefined; readonly usual: number | null },
  ): Promise<readonly string[]> {
    const maps = await readMaps(data);
    if (maps.length === 0) {
      throw new EngineError('no-density', 'The map has nothing around those atoms.');
    }
    const added = maps.map((map): DensitySet => {
      const usualLevel =
        map.kind === 'em'
          ? (levels.usual ?? map.full.mean + USUAL.em * map.full.sigma)
          : USUAL[map.kind];
      return {
        ...about,
        name: map.kind === 'fo-fc' ? differenceOf(name) : name,
        enabled: true,
        map,
        usualLevel,
        // The difference map has a scale of its own, so a level that was asked for isn't for it.
        level: (map.kind === 'fo-fc' ? undefined : levels.level) ?? startOf(map, usualLevel),
      };
    });
    const before = this.sets;
    const replaced = new Set([name, differenceOf(name)].map((one) => one.toLowerCase()));
    this.sets = [...before.filter((one) => !replaced.has(one.name.toLowerCase())), ...added];
    try {
      await this.draw();
    } catch (error) {
      this.sets = before;
      await this.draw();
      throw error;
    }
    return added.map((one) => one.name);
  }

  async change({ level, radius, style }: DensityChange, name?: string): Promise<void> {
    const before = this.sets;
    this.sets = before.map((one) => {
      if (name !== undefined && !isCalled(one, name)) return one;
      return {
        ...one,
        level: level ?? one.level,
        // A whole map has no atoms to stay near.
        radius: one.radius === null ? null : (radius ?? one.radius),
        style: style ?? one.style,
      };
    });
    try {
      await this.draw();
    } catch (error) {
      this.sets = before;
      await this.draw();
      throw error;
    }
  }

  summaries(light: boolean): DensitySummary[] {
    const objects = this.tools.objects();
    return this.sets.flatMap((one) => {
      const object = objects.find(({ id }) => id === one.object);
      if (!object) return [];
      const { name, entry, level, usualLevel, radius, style, map } = one;
      return {
        name,
        enabled: one.enabled && object.enabled,
        object: object.name,
        map: map.kind,
        entry,
        level,
        usualLevel,
        levels: rangeOf(one),
        radius,
        style,
        coarse: Math.abs(map.sigma / map.full.sigma - 1) > 0.02,
        colors: this.colorsOf(map.kind, light),
      };
    });
  }

  /** How high a map is at its atoms. */
  heights(name: string): readonly number[] {
    const one = this.find(name)!;
    const { map } = one;
    return Array.from(valuesAt(map, one.atoms), (value) =>
      map.kind === 'em' ? levelOf(map, value) : (value - map.mean) / map.sigma,
    );
  }

  /** Draw what looks different now, and take away what is gone. */
  draw(light = this.light): Promise<void> {
    this.light = light;
    const next = this.drawing.then(() => this.redraw(light));
    this.drawing = next.catch(() => {});
    return next;
  }
  private light = false;

  private async redraw(light: boolean): Promise<void> {
    const wanted = new Map<string, () => Promise<string>>();
    const mists = new Map<string, () => Promise<MistWanted | null>>();
    const { mist } = this.tools;
    const objects = this.tools.objects();
    for (const one of this.sets) {
      const object = objects.find(({ id }) => id === one.object);
      if (!one.enabled || !object?.enabled) continue;
      const { map, atoms, radius, style } = one;
      const { place } = object;
      levelsOf(one).forEach((level, i) => {
        const color = this.colorsOf(map.kind, light)[i]!;
        const around = radius === null ? null : atoms;
        // Which atoms they are goes with the map: every download is read anew.
        const key = JSON.stringify([this.numberOf(map), level, radius, style, place, color]);
        const job = { map, level, around, radius: radius ?? 0 };
        if (style === 'mist' && mist) {
          mists.set(key, async () => {
            const cells = await mist(job);
            return cells && mistFrom(cells, place, color, radius);
          });
          return;
        }
        // Where there is no mist, a whole map is a surface and the rest is mesh, as usual.
        const instead = style === 'mist' ? (radius === null ? 'surface' : 'mesh') : style;
        wanted.set(key, async () => {
          const contour = await this.tools.contour({ ...job, style: instead });
          checkSize(contour);
          return this.tools.draw(contour, place, color);
        });
      });
    }
    // What was there stays until there is something else, so that nothing flickers.
    const made = await Promise.all(
      [...wanted]
        .filter(([key]) => !this.shapes.has(key))
        .map(async ([key, make]) => [key, await make()] as const),
    );
    const misty = await Promise.all(
      [...mists]
        .filter(([key]) => !this.mists.has(key))
        .map(async ([key, make]) => [key, await make()] as const),
    );
    for (const [key, one] of misty) this.mists.set(key, one);
    const gone = [...this.mists.keys()].filter((key) => !mists.has(key));
    for (const key of gone) this.mists.delete(key);
    if (misty.length > 0 || gone.length > 0) {
      this.tools.setMists([...this.mists.values()].filter((one) => one !== null));
    }
    for (const [key, ref] of made) this.shapes.set(key, ref);
    for (const [key, ref] of [...this.shapes]) {
      if (wanted.has(key)) continue;
      this.shapes.delete(key);
      await this.tools.discard(ref);
    }
  }

  private colorsOf(kind: MapKind, light: boolean): readonly Rgb[] {
    const { density, onLight } = this.palette;
    const colors = kind === 'fo-fc' ? [density.missing, density.surplus] : [density.map];
    return light ? colors.map(onLight) : colors;
  }

  private find(name: string): DensitySet | undefined {
    return this.sets.find((one) => isCalled(one, name));
  }

  private numberOf(map: DensityMap): number {
    const known = this.numbers.get(map);
    if (known !== undefined) return known;
    this.numbers.set(map, ++this.lastNumber);
    return this.lastNumber;
  }
}

/** Mist around a few atoms has to be thicker to be seen than that of a whole map. */
function mistFrom(
  { cells, size, toSpace, highest, sphere }: MistCells,
  place: Mat4 | null,
  color: Rgb,
  radius: number | null,
): MistWanted {
  const at = Mat4.fromArray(Mat4(), toSpace as number[], 0);
  if (place) Mat4.mul(at, place, at);
  const [x, y, z, reach] = sphere;
  const middle = Vec3.create(x, y, z);
  if (place) Vec3.transformMat4(middle, middle, place);
  return {
    cells,
    size,
    toScene: at,
    level: (1 - LOWEST) / (highest - LOWEST),
    thickness: radius === null ? Math.max(0.03, Math.min(0.7, 8 / reach)) : 0.75,
    color: [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255],
    sphere: [middle[0]!, middle[1]!, middle[2]!, reach],
  };
}

const differenceOf = (name: string) => `${name}_diff`;

/** Both names that `density` gives, for whoever has to check that they are free. */
export const densityNames = (name: string): readonly string[] => [name, differenceOf(name)];

const isCalled = (one: { readonly name: string }, name: string) =>
  one.name.toLowerCase() === name.toLowerCase();

/**
 * Where to start. A whole map can be sampled so coarsely that little is left of its peaks, and the
 * recommended level would leave only fragments.
 */
function startOf(map: DensityMap, usualLevel: number): number {
  const { mean, sigma } = map.full;
  if (map.kind !== 'em' || map.sigma > sigma * FLATTENED) return usualLevel;
  return Math.min(usualLevel, Number((mean + 2.5 * sigma).toPrecision(2)));
}

/** The values to draw a map at. */
function levelsOf({ map, level }: DensitySet): number[] {
  if (map.kind === 'em') return [levelFrom(map, level)];
  if (map.kind === '2fo-fc') return [levelAt(map, level)];
  return [levelAt(map, Math.abs(level)), levelAt(map, -Math.abs(level))];
}

/** From where noise begins up to where nearly nothing is left. */
function rangeOf({ map, usualLevel }: DensitySet): DensitySummary['levels'] {
  if (map.kind !== 'em') return RANGES[map.kind];
  let most = -Infinity;
  for (const value of map.values) if (value > most) most = value;
  const low = map.full.mean + map.full.sigma;
  const high = Math.max(levelOf(map, most), 1.5 * usualLevel);
  // A round step, about a hundredth of the way.
  const step = 10 ** Math.floor(Math.log10((high - low) / 50));
  const round = (value: number, up: boolean) =>
    Number(((up ? Math.ceil(value / step) : Math.floor(value / step)) * step).toPrecision(6));
  return { low: round(low, true), high: round(high, false), step: Number(step.toPrecision(3)) };
}

function checkSize(contour: Contour): void {
  const size = 'lines' in contour ? contour.lines.length : contour.indices.length;
  if (size <= MOST) return;
  throw new EngineError(
    'no-density',
    'That is too much density to draw at once. Use a higher level or fewer atoms.',
  );
}

/** Move positions from the scene back to where the file has them, and find what holds them. */
export function inFileFrame(
  positions: readonly number[],
  place: Mat4 | null,
): { atoms: Float32Array; low: Vec3; high: Vec3 } {
  const atoms = Float32Array.from(positions);
  const back = place && Mat4.invert(Mat4(), place);
  const [low, high] = [
    Vec3.create(Infinity, Infinity, Infinity),
    Vec3.create(-Infinity, -Infinity, -Infinity),
  ];
  const at = Vec3();
  for (let i = 0; i < atoms.length; i += 3) {
    Vec3.fromArray(at, atoms, i);
    if (back) Vec3.transformMat4(at, at, back);
    Vec3.toArray(at, atoms, i);
    Vec3.min(low, low, at);
    Vec3.max(high, high, at);
  }
  return { atoms, low, high };
}
