import {
  type ElementIndex,
  type Model,
  type Structure,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { OrderedSet } from 'molstar/lib/mol-data/int';
import type { Legend, Rgb } from '../../types';
import { Atoms, countCopies } from './atoms';
import { atomsFlaggedIn, type Matches } from './carry-over';
import type { Paint } from './schemes';

/** A colour for each atom of a model. */
interface Layer {
  /** For dark backgrounds, and for light ones. */
  readonly dark: Uint32Array;
  readonly light: Uint32Array;
  /** Which of the table's `paints` each atom got its colour from; 0 is none. */
  readonly source: Uint16Array;
}

/**
 * Colour is a property of each atom, as in PyMOL: representations read it, and changing it never
 * rebuilds geometry. One table per model, shared by all of the model's representations.
 */
interface Table extends Layer {
  /** A copy from since the last change. */
  saved: SavedColors | null;
  readonly paints: (Paint | null)[];
  /**
   * The copies in an assembly that were coloured apart from the others, by the name of the operator
   * that makes them (E14-S5).
   */
  readonly copies: Map<string, Layer>;
}

/** The colours of a model at some time. It is shared by all snapshots since, so it never changes. */
export type SavedColors = Omit<Table, 'saved'>;

const tables = new WeakMap<Model, Table>();

const UNPAINTED = 0xcccccc;

/** Without `copy`, the name of an operator, the colour that all copies share. */
export function colorOf(model: Model, atom: ElementIndex, light: boolean, copy?: string): Rgb {
  const table = tables.get(model);
  const layer = (copy !== undefined && table?.copies.get(copy)) || table;
  return layer?.[light ? 'light' : 'dark'][atom] ?? UNPAINTED;
}

/** Whether some copies in an assembly have colours of their own. */
export const hasCopyColors = (model: Model): boolean => (tables.get(model)?.copies.size ?? 0) > 0;

const layerOf = (table: Table, unit: Unit): Layer =>
  table.copies.get(unit.conformation.operator.name) ?? table;

const clone = ({ dark, light, source }: Layer): Layer => ({
  dark: dark.slice(),
  light: light.slice(),
  source: source.slice(),
});

/** Returns how many atoms got a colour. */
export function apply(paint: Paint, atoms: Atoms): number {
  let painted = 0;
  const places = new Map<Table, number>();
  const isPartial = partial(atoms);
  Atoms.forEachLocation(atoms, (location) => {
    const { unit, element } = location;
    if (!Unit.isAtomic(unit)) return;
    const color = paint.color(location);
    if (color === null) return;
    const table = tableFor(unit.model);
    let place = places.get(table);
    if (place === undefined) places.set(table, (place = placeFor(table)));
    table.saved = null;
    table.paints[place] = paint;
    const light = paint.onLight(color);
    const put = (layer: Layer) => {
      layer.dark[element] = color;
      layer.light[element] = light;
      layer.source[element] = place;
    };
    if (paint.byCopy || isPartial(unit.model, element)) {
      const { name } = unit.conformation.operator;
      let layer = table.copies.get(name);
      if (!layer) table.copies.set(name, (layer = clone(table)));
      put(layer);
    } else {
      put(table);
      table.copies.forEach(put);
    }
    painted++;
  });
  // Nothing sets the copies apart once all of them were coloured alike.
  if (!paint.byCopy && painted === atoms.structure.elementCount) {
    for (const table of places.keys()) table.copies.clear();
  }
  return painted;
}

/** Tells whether an atom of a model is in `atoms` with some of its copies, but not with all. */
function partial(atoms: Atoms): (model: Model, atom: ElementIndex) => boolean {
  const { structure } = atoms;
  if (countCopies(structure) === 1) return () => false;
  const missing = new Map<Model, Int32Array>();
  const countIn = (model: Model) => {
    let counts = missing.get(model);
    if (!counts) {
      counts = new Int32Array(model.atomicHierarchy.atoms._rowCount);
      missing.set(model, counts);
    }
    return counts;
  };
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    const counts = countIn(unit.model);
    for (let i = 0; i < unit.elements.length; i++) counts[unit.elements[i]!]!++;
  }
  Atoms.forEachLocation(atoms, ({ unit, element }) => {
    if (Unit.isAtomic(unit)) countIn(unit.model)[element]!--;
  });
  return (model, atom) => countIn(model)[atom]! > 0;
}

/** Somewhere to note a new paint: where no atom has the old one any more, or at the end. */
function placeFor(table: Table): number {
  const used = new Uint8Array(table.paints.length);
  for (const { source } of [table, ...table.copies.values()]) {
    for (const place of source) used[place] = 1;
  }
  const free = used.indexOf(0, 1);
  return free > 0 ? free : table.paints.length;
}

/** What the atoms of `structure` got their colours from, and which atoms those are. */
export function paintsIn(structure: Structure): { paint: Paint; atoms: Atoms }[] {
  const table = tables.get(structure.models[0]!);
  if (!table) return [];
  return table.paints.flatMap((paint, place) => {
    if (!paint) return [];
    const flags = new Map<Layer, Uint8Array>();
    const atoms = atomsFlaggedIn(structure, (unit) => {
      const layer = layerOf(table, unit);
      let found = flags.get(layer);
      if (!found) {
        found = Uint8Array.from(layer.source, (one) => (one === place ? 1 : 0));
        flags.set(layer, found);
      }
      return found;
    });
    return Atoms.isEmpty(atoms) ? [] : [{ paint, atoms }];
  });
}

/** Longer lists don't help, and leave no room for the molecule. */
const MOST_KEYS = 12;

/** What the colours of `parts` mean, leaving out those that no atom has. */
export function legendsOf(parts: readonly Atoms[], light: boolean): Legend[] {
  const found = new Map<Paint, Set<Rgb>>();
  for (const { elements } of parts) {
    for (const { unit, indices } of elements) {
      const table = Unit.isAtomic(unit) && tables.get(unit.model);
      if (!table || !table.paints.some((paint) => paint?.legend)) continue;
      const layer = layerOf(table, unit);
      const used = table.paints.map((paint) => {
        if (!paint?.legend) return null;
        return found.get(paint) ?? new Set<Rgb>();
      });
      OrderedSet.forEach(indices, (i) => {
        const atom = unit.elements[i]!;
        used[layer.source[atom]!]?.add(layer.dark[atom]!);
      });
      used.forEach((colors, place) => {
        if (colors?.size) found.set(table.paints[place]!, colors);
      });
    }
  }
  return [...found].map(([paint, colors]) => describe(paint, colors, light));
}

function describe({ legend, onLight, complete }: Paint, used: Set<Rgb>, light: boolean): Legend {
  const adapt = (color: Rgb) => (light ? onLight(color) : color);
  if (legend!.kind === 'ramp') return { ...legend!, colors: legend!.colors.map(adapt) };
  const keys = legend!.keys.filter(({ color }) => complete || used.has(color));
  const more = keys.length - MOST_KEYS;
  return {
    ...legend!,
    ...(more > 0 ? { note: `and ${more} more` } : {}),
    keys: keys.slice(0, MOST_KEYS).map(({ label, color }) => ({ label, color: adapt(color) })),
  };
}

/** Give the atoms of `to` the colours of the same atoms in `from`. */
export function carryColors(from: Model, to: Model, matches: Matches): void {
  if (from === to) return;
  const [source, target] = [tableFor(from), tableFor(to)];
  wear(target, source, matches);
}

function wear(target: Table, source: SavedColors, matches: Matches): void {
  target.saved = null;
  target.paints.splice(0, Infinity, ...source.paints);
  const copy = (to: Layer, from: Layer) => {
    matches.forEach((match, atom) => {
      to.dark[atom] = match >= 0 ? from.dark[match]! : UNPAINTED;
      to.light[atom] = match >= 0 ? from.light[match]! : UNPAINTED;
      to.source[atom] = match >= 0 ? from.source[match]! : 0;
    });
  };
  copy(target, source);
  target.copies.clear();
  for (const [name, layer] of source.copies) {
    const next = clone(target);
    copy(next, layer);
    target.copies.set(name, next);
  }
}

const cloneAll = (copies: ReadonlyMap<string, Layer>) =>
  new Map(Array.from(copies, ([name, layer]) => [name, clone(layer)]));

export function saveColors(model: Model): SavedColors {
  const table = tableFor(model);
  table.saved ??= {
    ...clone(table),
    paints: [...table.paints],
    copies: cloneAll(table.copies),
  };
  return table.saved;
}

/**
 * Give a model the colours that it, or another one, had. `matches` says which atoms are the same
 * if it was another. Returns whether that changes anything.
 */
export function restoreColors(model: Model, saved: SavedColors, matches?: Matches): boolean {
  const table = tableFor(model);
  if (table.saved === saved) return false;
  if (matches) wear(table, saved, matches);
  else {
    table.dark.set(saved.dark);
    table.light.set(saved.light);
    table.source.set(saved.source);
    table.paints.splice(0, Infinity, ...saved.paints);
    table.copies.clear();
    for (const [name, layer] of cloneAll(saved.copies)) table.copies.set(name, layer);
    table.saved = saved;
  }
  return true;
}

function tableFor(model: Model): Table {
  let table = tables.get(model);
  if (!table) {
    const count = model.atomicHierarchy.atoms._rowCount;
    table = {
      saved: null,
      dark: new Uint32Array(count).fill(UNPAINTED),
      light: new Uint32Array(count).fill(UNPAINTED),
      source: new Uint16Array(count),
      paints: [null],
      copies: new Map(),
    };
    tables.set(model, table);
  }
  return table;
}
