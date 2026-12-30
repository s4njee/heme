import { Column, Table } from 'molstar/lib/mol-data/db';
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { createModels } from 'molstar/lib/mol-model-formats/structure/basic/parser';
import { createBasic } from 'molstar/lib/mol-model-formats/structure/basic/schema';
import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import { type ElementIndex, Model, type Structure, Unit } from 'molstar/lib/mol-model/structure';
import { VdwRadius } from 'molstar/lib/mol-model/structure/model/properties/atomic';
import type { RuntimeContext } from 'molstar/lib/mol-task';
import type { Matches } from './carry-over';
import { linkPolymers } from './links';
import { buildSideChain, SIDE_CHAINS } from './sidechains';

/**
 * Making one amino acid into another (E13-S10). The backbone stays where it is and the new side
 * chain is built on it from ideal geometry, so this says what the shape would look like — never
 * whether the protein would put up with it.
 */
export interface Mutated {
  readonly model: Model;
  /** For each atom of the new model, the same one in the old, or -1 where it is new. */
  readonly matches: Matches;
  /** The same, but new atoms point at the one they were built from. */
  readonly parents: Matches;
  readonly added: number;
  readonly removed: number;
}

/** The atoms a residue keeps when its side chain is replaced, hydrogens of the backbone with it. */
const KEPT = /^(N|CA|C|O|OXT|H|H1|H2|H3|HN|HA|HA2|HA3|HXT)$/;

export function canMutate(model: Model): boolean {
  return MmcifFormat.is(model.sourceData);
}

/** Whether Heme can make a residue into this one. */
export function isAminoAcid(component: string): boolean {
  return component.toUpperCase() in SIDE_CHAINS;
}

/**
 * For a model that `mutateResidue` made, the row of the file that each of its atoms came from.
 * Mol* numbers the atoms of a new model by the rows it was given, which are no longer the file's
 * own, so the next change would read the wrong ones.
 */
const sourceRows = new WeakMap<Model, Int32Array>();

export const rowOf = (model: Model, atom: number): number =>
  sourceRows.get(model)?.[atom] ?? model.atomicHierarchy.atomSourceIndex.value(atom);

const placeOf = (model: Model, atom: number): Vec3 => {
  const { x, y, z } = model.atomicConformation;
  return Vec3.create(x[atom]!, y[atom]!, z[atom]!);
};

/**
 * A model in which one residue is another amino acid, its side chain built at the given χ angles.
 * Only the first of several alternate locations is kept, since a side chain can't be in two shapes
 * at once once it is another one.
 */
export async function mutateResidue(
  ctx: RuntimeContext,
  model: Model,
  residue: number,
  to: string,
  chis: readonly number[],
): Promise<Mutated | null> {
  if (!MmcifFormat.is(model.sourceData)) return null;
  linkPolymers(model);
  const component = to.toUpperCase();
  const wanted = SIDE_CHAINS[component];
  if (!wanted) return null;
  const { atoms, residueAtomSegments } = model.atomicHierarchy;
  const { offsets } = residueAtomSegments;
  const [first, last] = [offsets[residue]!, offsets[residue + 1]!];
  const own = new Map<string, number>();
  for (let atom = first; atom < last; atom++) {
    const name = atoms.label_atom_id.value(atom);
    if (!own.has(name)) own.set(name, atom);
  }
  const backbone = ['N', 'CA', 'C'].map((name) => own.get(name));
  if (backbone.some((atom) => atom === undefined)) return null;
  const [n, ca, c] = backbone.map((atom) => placeOf(model, atom!)) as [Vec3, Vec3, Vec3];
  const beta = own.get('CB');
  const keepsBeta = beta !== undefined && component !== 'GLY';
  const built = buildSideChain(
    component,
    { n, ca, c, ...(keepsBeta ? { cb: placeOf(model, beta) } : {}) },
    chis,
  );
  if (keepsBeta) built.delete('CB');

  const rows: number[] = [];
  const matches: number[] = [];
  const parents: number[] = [];
  const names: string[] = [];
  const places = new Map<number, Vec3>();
  const elements = new Map<number, string>();
  let removed = 0;
  // Mol* groups equal chains together; the file's own order keeps the chains as they were.
  const inFile = Array.from({ length: offsets.length - 1 }, (_, one) => one).sort(
    (a, b) => rowOf(model, offsets[a]!) - rowOf(model, offsets[b]!),
  );
  for (const one of inFile) {
    const [start, end] = [offsets[one]!, offsets[one + 1]!];
    for (let atom = start; atom < end; atom++) {
      const name = atoms.label_atom_id.value(atom);
      if (one === residue) {
        const alternate = atoms.label_alt_id.value(atom);
        const kept = KEPT.test(name) || (keepsBeta && name === 'CB');
        if (!kept || (alternate && atom !== own.get(name))) {
          removed++;
          continue;
        }
      }
      rows.push(rowOf(model, atom));
      matches.push(atom);
      parents.push(atom);
      names.push(name);
    }
    if (one !== residue) continue;
    const root = keepsBeta ? beta : own.get('CA')!;
    for (const [name, place] of built) {
      places.set(rows.length, place);
      elements.set(rows.length, name.charAt(0));
      rows.push(rowOf(model, own.get('CA')!));
      matches.push(-1);
      parents.push(name === 'CB' ? own.get('CA')! : root!);
      names.push(name);
    }
  }

  const basic = createBasic(model.sourceData.data.db, true);
  const { atom_site: old } = basic;
  const view = Table.view(old, old._schema, rows);
  const isNew = (row: number) => places.has(row);
  const mutated = new Set(
    rows.flatMap((_, row) =>
      (matches[row]! >= first && matches[row]! < last) || isNew(row) ? [row] : [],
    ),
  );
  let next = 0;
  for (let row = 0; row < old._rowCount; row++) next = Math.max(next, old.id.value(row));
  const texts = (column: Column<string>, value: (row: number) => string | null) =>
    Column.ofStringArray(rows.map((_, row) => value(row) ?? column.value(row)));
  const axis = (column: Column<number>, i: number) =>
    Column.ofFloatArray(
      Float32Array.from(rows, (_, row) => places.get(row)?.[i] ?? column.value(row)),
    );
  const atom_site = {
    ...view,
    id: Column.ofIntArray(rows.map((_, row) => (isNew(row) ? ++next : view.id.value(row)))),
    type_symbol: texts(view.type_symbol, (row) => elements.get(row) ?? null),
    label_atom_id: texts(view.label_atom_id, (row) => (isNew(row) ? names[row]! : null)),
    auth_atom_id: texts(view.auth_atom_id, (row) => (isNew(row) ? names[row]! : null)),
    label_comp_id: texts(view.label_comp_id, (row) => (mutated.has(row) ? component : null)),
    auth_comp_id: texts(view.auth_comp_id, (row) => (mutated.has(row) ? component : null)),
    label_alt_id: texts(view.label_alt_id, (row) => (mutated.has(row) ? '' : null)),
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
  sourceRows.set(result, inOrder(rows));
  return {
    model: result,
    matches: inOrder(matches),
    parents: inOrder(parents),
    added: places.size,
    removed,
  };
}

/** Two atoms that are closer than their van der Waals shells allow. */
export interface Overlap {
  readonly atom: string;
  readonly unit: Unit.Atomic;
  readonly element: ElementIndex;
  readonly other: { readonly unit: Unit.Atomic; readonly element: ElementIndex };
  readonly otherAtom: string;
  readonly distance: number;
  readonly overlap: number;
}

/** How much two atoms may share before it counts, in ångströms. */
const ALLOWED = 0.5;
/** A hydrogen bond holds two atoms closer than their shells, and is no clash. */
const POLAR = 0.6;
const FARTHEST = 5;

/**
 * Atoms of `structure` that the atoms of `residue` run into. Water is left out: it finds somewhere
 * else to be. Neighbours in the chain are left out too, since they are bonded.
 */
export function overlapsWith(
  structure: Structure,
  residue: { readonly unit: Unit.Atomic; readonly atoms: readonly ElementIndex[] },
): Overlap[] {
  const { unit } = residue;
  const residues = unit.model.atomicHierarchy.residueAtomSegments.index;
  const own = residues[residue.atoms[0]!]!;
  const places = residue.atoms.map((element) => ({
    element,
    at: unit.conformation.position(element, Vec3()),
    name: unit.model.atomicHierarchy.atoms.label_atom_id.value(element),
    radius: VdwRadius(unit.model.atomicHierarchy.atoms.type_symbol.value(element)),
    polar: /^[NOS]/.test(unit.model.atomicHierarchy.atoms.label_atom_id.value(element)),
  }));
  const found: Overlap[] = [];
  const point = Vec3();
  for (const one of places) {
    const near = structure.lookup3d.find(one.at[0]!, one.at[1]!, one.at[2]!, FARTHEST);
    for (let i = 0; i < near.count; i++) {
      const other = near.units[i]!;
      if (!Unit.isAtomic(other)) continue;
      const element = other.elements[near.indices[i]!]!;
      const { atoms, residueAtomSegments } = other.model.atomicHierarchy;
      const theirs = residueAtomSegments.index[element]!;
      // Its own atoms, and those of the residues it is bonded to in the chain.
      if (other === unit && Math.abs(theirs - own) <= 1) continue;
      const symbol = atoms.type_symbol.value(element);
      if (/^[HD]$/.test(String(symbol))) continue;
      if (atoms.label_comp_id.value(element) === 'HOH') continue;
      const name = atoms.label_atom_id.value(element);
      other.conformation.position(element, point);
      const distance = Vec3.distance(one.at, point);
      const polar = one.polar && /^[NOS]/.test(name);
      const overlap = one.radius + VdwRadius(symbol) - distance;
      if (overlap <= ALLOWED + (polar ? POLAR : 0)) continue;
      found.push({
        atom: one.name,
        unit,
        element: one.element,
        other: { unit: other, element },
        otherAtom: name,
        distance,
        overlap,
      });
    }
  }
  return found.sort((a, b) => b.overlap - a.overlap);
}
