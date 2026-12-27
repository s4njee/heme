import { Column, Table } from 'molstar/lib/mol-data/db';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { createModels } from 'molstar/lib/mol-model-formats/structure/basic/parser';
import { createBasic } from 'molstar/lib/mol-model-formats/structure/basic/schema';
import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import { ComponentBond } from 'molstar/lib/mol-model-formats/structure/property/bonds/chem_comp';
import { AtomGeometry } from 'molstar/lib/mol-model-props/computed/chemistry/geometry';
import { Model, Structure, Unit } from 'molstar/lib/mol-model/structure';
import { BondType } from 'molstar/lib/mol-model/structure/model/types';
import type { RuntimeContext } from 'molstar/lib/mol-task';
import type { Matches } from './carry-over';
import { linkPolymers } from './links';
import { valencesOf } from './valence';

export interface Hydrogenated {
  readonly model: Model;
  /** For each atom of the new model, the same one in the old, or -1 for the new hydrogens. */
  readonly matches: Matches;
  /** The same, but for hydrogens the atom that they are bound to. */
  readonly parents: Matches;
  readonly added: number;
}

/** Ångströms, as neutron diffraction finds them. */
const LENGTHS: Readonly<Record<string, number>> = { C: 1.09, N: 1.01, O: 0.96, S: 1.34 };

const TETRAHEDRAL = (109.4712 * Math.PI) / 180;
const TRIGONAL = (120 * Math.PI) / 180;

/** Heme can only add atoms to files of this kind. Heme reads PDB files as such, too. */
export function canHydrogenate(model: Model): boolean {
  return MmcifFormat.is(model.sourceData);
}

/**
 * A model with the hydrogens that the flagged atoms of `model` lack, at the angles that their
 * neighbours leave for them. Null if they lack none.
 */
export async function hydrogenate(
  ctx: RuntimeContext,
  model: Model,
  wanted: Uint8Array,
): Promise<Hydrogenated | null> {
  if (!MmcifFormat.is(model.sourceData)) return null;
  linkPolymers(model);
  const { atoms, residueAtomSegments } = model.atomicHierarchy;
  const found = await placeHydrogens(ctx, model, wanted);
  if (found.size === 0) return null;

  const rows: number[] = [];
  const matches: number[] = [];
  const parents: number[] = [];
  const names: string[] = [];
  const places = new Map<number, Vec3>();
  const { atomSourceIndex } = model.atomicHierarchy;
  const { offsets } = residueAtomSegments;
  // Mol* puts equal molecules next to each other. In the order of the file, chains stay A, B, C, D.
  const inFile = Array.from({ length: offsets.length - 1 }, (_, residue) => residue).sort(
    (a, b) => atomSourceIndex.value(offsets[a]!) - atomSourceIndex.value(offsets[b]!),
  );
  for (const residue of inFile) {
    const [start, end] = [offsets[residue]!, offsets[residue + 1]!];
    const used = new Set<string>();
    for (let atom = start; atom < end; atom++) {
      rows.push(atomSourceIndex.value(atom));
      matches.push(atom);
      parents.push(atom);
      names.push(atoms.label_atom_id.value(atom));
      used.add(atoms.label_atom_id.value(atom));
    }
    for (let atom = start; atom < end; atom++) {
      const positions = found.get(atom);
      if (!positions) continue;
      const called = namesFor(model, atom, positions.length, used);
      positions.forEach((position, i) => {
        places.set(rows.length, position);
        rows.push(atomSourceIndex.value(atom));
        matches.push(-1);
        parents.push(atom);
        names.push(called[i]!);
      });
    }
  }

  const basic = createBasic(model.sourceData.data.db, true);
  const { atom_site: old } = basic;
  const view = Table.view(old, old._schema, rows);
  const isNew = (row: number) => places.has(row);
  let next = 0;
  for (let row = 0; row < old._rowCount; row++) next = Math.max(next, old.id.value(row));
  const texts = (column: Column<string>, value: (row: number) => string) =>
    Column.ofStringArray(rows.map((_, row) => (isNew(row) ? value(row) : column.value(row))));
  const axis = (column: Column<number>, i: number) =>
    Column.ofFloatArray(
      Float32Array.from(rows, (_, row) => places.get(row)?.[i] ?? column.value(row)),
    );
  const atom_site = {
    ...view,
    id: Column.ofIntArray(rows.map((_, row) => (isNew(row) ? ++next : view.id.value(row)))),
    type_symbol: texts(view.type_symbol, () => 'H'),
    label_atom_id: texts(view.label_atom_id, (row) => names[row]!),
    auth_atom_id: texts(view.auth_atom_id, (row) => names[row]!),
    Cartn_x: axis(view.Cartn_x, 0),
    Cartn_y: axis(view.Cartn_y, 1),
    Cartn_z: axis(view.Cartn_z, 2),
  } as typeof old;
  const made = await createModels({ ...basic, atom_site }, model.sourceData, ctx);
  const result = made.representative;
  Model.TrajectoryInfo.set(result, Model.TrajectoryInfo.get(model));
  // From the order of the rows back to that of the model.
  const order = result.atomicHierarchy.atomSourceIndex;
  const inOrder = (all: readonly number[]) =>
    Int32Array.from({ length: all.length }, (_, atom) => all[order.value(atom)]!);
  return {
    model: result,
    matches: inOrder(matches),
    parents: inOrder(parents),
    added: places.size,
  };
}

/** Where the missing hydrogens of each atom go. */
async function placeHydrogens(
  ctx: RuntimeContext,
  model: Model,
  wanted: Uint8Array,
): Promise<Map<number, Vec3[]>> {
  const { structure, valences } = await valencesOf(ctx, model);
  const found = new Map<number, Vec3[]>();
  for (const unit of structure.units) {
    const valence = valences.get(unit.id);
    if (!Unit.isAtomic(unit) || !valence) continue;
    for (let i = 0; i < unit.elements.length; i++) {
      const atom = unit.elements[i]!;
      const missing = valence.implicitH[i]!;
      if (missing <= 0 || !wanted[atom]) continue;
      const element = String(model.atomicHierarchy.atoms.type_symbol.value(atom));
      const at = unit.conformation.position(atom, Vec3());
      const neighbours = neighboursOf(structure, unit, i);
      const directions = directionsFor(at, neighbours, valence.idealGeometry[i]!, missing);
      const length = LENGTHS[element] ?? 1;
      found.set(
        atom,
        directions.map((direction) => Vec3.scaleAndAdd(Vec3(), at, direction, length)),
      );
    }
  }
  return found;
}

interface Neighbour {
  readonly at: Vec3;
  /** Another atom bound to this one, to turn hydrogens away from. */
  readonly beyond: Vec3 | null;
}

function neighboursOf(structure: Structure, unit: Unit.Atomic, index: number): Neighbour[] {
  const self = unit.elements[index]!;
  return boundTo(structure, unit, index).map(({ unit: other, index: i }) => {
    const beyond = boundTo(structure, other, i).find(
      (one) => one.unit !== unit || one.unit.elements[one.index] !== self,
    );
    return {
      at: positionAt(other, i),
      beyond: beyond ? positionAt(beyond.unit, beyond.index) : null,
    };
  });
}

const positionAt = (unit: Unit.Atomic, index: number) =>
  unit.conformation.position(unit.elements[index]!, Vec3());

function boundTo(
  structure: Structure,
  unit: Unit.Atomic,
  index: number,
): { unit: Unit.Atomic; index: number }[] {
  const found: { unit: Unit.Atomic; index: number }[] = [];
  const { offset, b, edgeProps } = unit.bonds;
  for (let edge = offset[index]!; edge < offset[index + 1]!; edge++) {
    if (BondType.isCovalent(edgeProps.flags[edge]!)) found.push({ unit, index: b[edge]! });
  }
  const { interUnitBonds } = structure;
  for (const edge of interUnitBonds.getEdgeIndices(index as never, unit.id)) {
    const bond = interUnitBonds.edges[edge]!;
    const other = structure.unitMap.get(bond.unitB);
    if (!BondType.isCovalent(bond.props.flag) || !other || !Unit.isAtomic(other)) continue;
    found.push({ unit: other, index: bond.indexB });
  }
  return found;
}

/** Unit vectors for `count` hydrogens. */
export function directionsFor(
  at: Vec3,
  neighbours: readonly Neighbour[],
  geometry: number,
  count: number,
): Vec3[] {
  const bonds = neighbours.map((one) => Vec3.normalize(Vec3(), Vec3.sub(Vec3(), one.at, at)));
  const planar = geometry === AtomGeometry.Trigonal;
  const [first, second] = bonds;
  if (!first) {
    const axis = Vec3.create(0, 0, 1);
    return [axis, ...around(axis, TETRAHEDRAL, Vec3.create(1, 0, 0), [0, 120, 240])].slice(
      0,
      count,
    );
  }
  if (geometry === AtomGeometry.Linear) return [Vec3.negate(Vec3(), first)];
  if (!second) {
    const beyond = neighbours[0]!.beyond;
    const side = beyond ? Vec3.sub(Vec3(), beyond, neighbours[0]!.at) : perpendicular(first);
    const angle = planar ? TRIGONAL : TETRAHEDRAL;
    return around(first, angle, side, planar ? [180, 0] : [180, 60, 300]).slice(0, count);
  }
  const sum = bonds.reduce((all, bond) => Vec3.add(all, all, bond), Vec3());
  const away =
    Vec3.magnitude(sum) > 1e-3
      ? Vec3.normalize(Vec3(), Vec3.negate(Vec3(), sum))
      : perpendicular(first);
  if (bonds.length > 2 || planar || count === 0) return [away];
  const across = Vec3.normalize(Vec3(), Vec3.cross(Vec3(), first, second));
  const [near, far] = [Math.cos(TETRAHEDRAL / 2), Math.sin(TETRAHEDRAL / 2)];
  return [far, -far].slice(0, count).map((aside) => {
    const direction = Vec3.scale(Vec3(), away, near);
    return Vec3.scaleAndAdd(direction, direction, across, aside);
  });
}

/** Directions at `angle` from `axis`, turned from `side` by some degrees. */
function around(axis: Vec3, angle: number, side: Vec3, turns: readonly number[]): Vec3[] {
  const x = Vec3.scaleAndSub(Vec3(), side, axis, Vec3.dot(side, axis));
  if (Vec3.magnitude(x) < 1e-3) Vec3.copy(x, perpendicular(axis));
  Vec3.normalize(x, x);
  const y = Vec3.cross(Vec3(), axis, x);
  return turns.map((degrees) => {
    const turn = (degrees * Math.PI) / 180;
    const direction = Vec3.scale(Vec3(), axis, Math.cos(angle));
    Vec3.scaleAndAdd(direction, direction, x, Math.sin(angle) * Math.cos(turn));
    return Vec3.scaleAndAdd(direction, direction, y, Math.sin(angle) * Math.sin(turn));
  });
}

function perpendicular(to: Vec3): Vec3 {
  const other = Math.abs(to[0]!) < 0.9 ? Vec3.create(1, 0, 0) : Vec3.create(0, 1, 0);
  return Vec3.normalize(Vec3(), Vec3.cross(Vec3(), to, other));
}

/** As the chemical dictionary calls them if the file quotes it, or else by its usual pattern. */
function namesFor(model: Model, atom: number, count: number, used: Set<string>): string[] {
  const { label_atom_id, label_comp_id, type_symbol } = model.atomicHierarchy.atoms;
  const parent = label_atom_id.value(atom);
  const known = ComponentBond.Provider.get(model)
    ?.entries.get(label_comp_id.value(atom))
    ?.map.get(parent)?.map;
  const listed = [...(known?.keys() ?? [])].filter((name) => /^\d?H/.test(name) && !used.has(name));
  const names =
    listed.length >= count
      ? listed.slice(0, count)
      : usualNames(parent, String(type_symbol.value(atom)), count);
  return names.map((name) => {
    let free = name;
    for (let n = 1; used.has(free); n++) free = `${name}${n}`;
    used.add(free);
    return free;
  });
}

function usualNames(parent: string, element: string, count: number): string[] {
  const rest = parent.slice(element.length);
  const stem = `${element === 'O' && rest.endsWith("'") ? 'HO' : 'H'}${rest}`;
  if (count === 1) return [stem];
  // A CH2 has HB2 and HB3, but a CH3 and an NH2 start at 1.
  const start = count === 2 && element === 'C' ? 2 : 1;
  return Array.from({ length: count }, (_, i) => `${stem}${start + i}`);
}
