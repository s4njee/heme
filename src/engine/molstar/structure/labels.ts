import {
  type ElementIndex,
  type Model,
  type StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { type Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { LabelPart, LabelProperty } from '../../types';
import { Atoms } from './atoms';
import type { Matches } from './carry-over';
import { secondaryStructure } from './residues';

type Location = StructureElement.Location;

export interface Label {
  readonly text: string;
  /** What it is about; labels of larger things are larger. */
  readonly level: 'atom' | 'residue' | 'chain';
  /** How far it is from its atom, along the axes of the file, if it was moved. */
  readonly offset?: Vec3;
}

/** Like colours, labels belong to atoms, by their index in the model. */
const tables = new WeakMap<Model, ReadonlyMap<number, Label>>();

export type SavedLabels = ReadonlyMap<number, Label>;
const NONE: SavedLabels = new Map();

export const saveLabels = (model: Model): SavedLabels => tables.get(model) ?? NONE;

/** Returns whether that changes anything. */
export function restoreLabels(model: Model, saved: SavedLabels, matches?: Matches): boolean {
  if (saveLabels(model) === saved) return false;
  tables.set(model, matches ? carried(saved, matches) : saved);
  return true;
}

export function labelOf(model: Model, atom: number): Label | undefined {
  return tables.get(model)?.get(atom);
}

/** Where a label is, before it is lifted towards the viewer. It turns along with its copy. */
export function placeOf(out: Vec3, unit: Unit, atom: ElementIndex, { offset }: Label): Vec3 {
  unit.conformation.position(atom, out);
  if (!offset) return out;
  return Vec3.add(out, out, turned(offset, unit.conformation.operator.matrix));
}

/** Mol*'s `transformDirection` makes everything 1 long. */
function turned(way: Vec3, m: Mat4): Vec3 {
  const [x, y, z] = way as unknown as readonly [number, number, number];
  return Vec3.create(
    m[0]! * x + m[4]! * y + m[8]! * z,
    m[1]! * x + m[5]! * y + m[9]! * z,
    m[2]! * x + m[6]! * y + m[10]! * z,
  );
}

/** What a way through the scene is along the axes of the file that a copy was made from. */
export function inFile(unit: Unit, way: Vec3): Vec3 {
  return turned(way, unit.conformation.operator.inverse);
}

/** Put the labels of `atoms` somewhere else. Returns how many there are. */
export function offsetLabels(atoms: Atoms, offset: Vec3): number {
  const model = atoms.structure.models[0]!;
  const table = new Map(tables.get(model));
  const moved = new Set<number>();
  Atoms.forEachLocation(atoms, ({ element }) => {
    const label = table.get(element);
    if (!label || moved.has(element)) return;
    moved.add(element);
    const { text, level } = label;
    const usual = Vec3.magnitude(offset) === 0;
    table.set(element, usual ? { text, level } : { text, level, offset });
  });
  if (moved.size > 0) tables.set(model, table);
  return moved.size;
}

/** The atoms that have labels. */
export function labelledIn(model: Model): Iterable<number> {
  return tables.get(model)?.keys() ?? [];
}

const LEVELS: Readonly<Record<LabelProperty, Label['level']>> = {
  model: 'chain',
  chain: 'chain',
  segi: 'chain',
  resn: 'residue',
  resi: 'residue',
  ss: 'residue',
  name: 'atom',
  elem: 'atom',
  alt: 'atom',
  b: 'atom',
  q: 'atom',
  index: 'atom',
  type: 'residue',
  x: 'atom',
  y: 'atom',
  z: 'atom',
};

/** The smallest thing that `parts` can tell apart. Plain text says something about each atom. */
function levelOf(parts: readonly LabelPart[]): Label['level'] {
  const levels = parts.flatMap((part) => ('property' in part ? [LEVELS[part.property]] : []));
  if (levels.length === 0 || levels.includes('atom')) return 'atom';
  return levels.includes('residue') ? 'residue' : 'chain';
}

/** Write `parts` next to `atoms`, or take their labels away. Returns how many there are now. */
export function applyLabels(atoms: Atoms, parts: readonly LabelPart[], object: string): number {
  const model = atoms.structure.models[0]!;
  // Snapshots keep the old one.
  const before = saveLabels(model);
  const table = new Map(before);
  tables.set(model, table);
  Atoms.forEachLocation(atoms, ({ element }) => void table.delete(element));
  if (parts.length === 0) return 0;

  const level = levelOf(parts);
  const groups = new Map<string, Spot[]>();
  // The copies of an assembly share their labels, so the first of them is enough.
  const seen = new Set<number>();
  Atoms.forEachLocation(atoms, (location) => {
    if (!Unit.isAtomic(location.unit) || seen.has(location.element)) return;
    seen.add(location.element);
    const key =
      level === 'atom'
        ? String(location.element)
        : level === 'residue'
          ? String(location.unit.residueIndex[location.element])
          : Props.chain.auth_asym_id(location);
    const spot: Spot = {
      atom: location.element,
      main: isMain(location),
      x: Props.atom.x(location),
      y: Props.atom.y(location),
      z: Props.atom.z(location),
      text: '',
    };
    const group = groups.get(key);
    if (group) group.push(spot);
    else groups.set(key, [{ ...spot, text: textOf(location, parts, object) }]);
  });
  let count = 0;
  for (const group of groups.values()) {
    const { text } = group[0]!;
    if (!text) continue;
    const { atom } = middleOf(group, level);
    const offset = before.get(atom)?.offset;
    // Other words can stay where the last ones were put.
    table.set(atom, offset ? { text, level, offset } : { text, level });
    count++;
  }
  return count;
}

interface Spot {
  readonly atom: number;
  readonly main: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly text: string;
}

/** Where the cartoon passes, so that a residue's label is next to it. */
const isMain = (location: Location) =>
  ['CA', "C4'"].includes(Props.atom.label_atom_id(location)) &&
  Props.entity.type(location) === 'polymer';

function middleOf(group: readonly Spot[], level: Label['level']): Spot {
  const main = group.filter((spot) => spot.main);
  if (level !== 'chain' && main.length > 0) return main[0]!;
  const candidates = main.length > 0 ? main : group;
  const mean = (get: (spot: Spot) => number) =>
    candidates.reduce((sum, spot) => sum + get(spot), 0) / candidates.length;
  const [x, y, z] = [mean((s) => s.x), mean((s) => s.y), mean((s) => s.z)];
  const distance = (s: Spot) => Math.hypot(s.x - x, s.y - y, s.z - z);
  return candidates.reduce((best, spot) => (distance(spot) < distance(best) ? spot : best));
}

function textOf(location: Location, parts: readonly LabelPart[], object: string): string {
  return parts
    .map((part) => ('text' in part ? part.text : propertyOf(location, part.property, object)))
    .join('');
}

function propertyOf(location: Location, property: LabelProperty, object: string): string {
  switch (property) {
    case 'model':
      return object;
    case 'chain':
      return Props.chain.auth_asym_id(location);
    case 'segi':
      return Props.chain.label_asym_id(location);
    case 'resn':
      return Props.atom.auth_comp_id(location);
    case 'resi':
      return `${Props.residue.auth_seq_id(location)}${Props.residue.pdbx_PDB_ins_code(location)}`;
    case 'ss':
      return secondaryStructure(location);
    case 'name':
      return Props.atom.auth_atom_id(location);
    case 'elem':
      return String(Props.atom.type_symbol(location));
    case 'alt':
      return Props.atom.label_alt_id(location);
    case 'b':
      return Props.atom.B_iso_or_equiv(location).toFixed(1);
    case 'q':
      return Props.atom.occupancy(location).toFixed(2);
    case 'index':
      return String(location.element + 1);
    case 'type':
      return Props.residue.group_PDB(location);
    case 'x':
    case 'y':
    case 'z':
      return Props.atom[property](location).toFixed(3);
  }
}

/** Give the atoms of `to` the labels of the same atoms in `from`. */
export function carryLabels(from: Model, to: Model, matches: Matches): void {
  if (from === to) return;
  tables.set(to, carried(saveLabels(from), matches));
}

function carried(source: SavedLabels, matches: Matches): SavedLabels {
  const table = new Map<number, Label>();
  matches.forEach((match, atom) => {
    const label = match >= 0 ? source.get(match) : undefined;
    if (label) table.set(atom, label);
  });
  return table;
}

/** What `parts` say about each of `atoms`. */
export function describeEach(atoms: Atoms, parts: readonly LabelPart[], object: string): string[] {
  const lines: string[] = [];
  Atoms.forEachLocation(atoms, (location) => {
    if (Unit.isAtomic(location.unit)) lines.push(textOf(location, parts, object));
  });
  return lines;
}
