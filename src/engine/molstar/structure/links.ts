import { StructConn } from 'molstar/lib/mol-model-formats/structure/property/bonds/struct_conn';
import { mmCIF_Schema } from 'molstar/lib/mol-io/reader/cif/schema/mmcif';
import { Column, Table } from 'molstar/lib/mol-data/db';
import { IndexPairBonds } from 'molstar/lib/mol-model-formats/structure/property/bonds/index-pair';
import { sortedCantorPairing } from 'molstar/lib/mol-data/util';
import {
  type ElementIndex,
  type Model,
  type ResidueIndex,
  type Structure,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { BondType } from 'molstar/lib/mol-model/structure/model/types';
import {
  getElementIdx,
  getElementThreshold,
  getPairingThreshold,
} from 'molstar/lib/mol-model/structure/structure/unit/bonds/common';

const linked = new WeakSet<Model>();

/** `copy` has the bonds of `original` already, if that was linked. */
export function linkLike(original: Model, copy: Model): void {
  if (linked.has(original)) linked.add(copy);
}

/**
 * Ångströms. PyMOL stops at 1.8 (CifMoleculeReader.cpp), which leaves a gap in 1LYZ, where one bond
 * is 1.83 long. Atoms that aren't bonded stay much farther apart than 2.
 */
const MAX_LINK = 2;

/**
 * Bonds each residue of a chain to the next where Mol* would find the atoms too far apart, as in
 * nine stretched peptide bonds of 4HHB. Without it, sticks have gaps and chains fall into pieces.
 *
 * Mol* works out bonds when they are first needed, so call this before making a structure.
 */
export function linkPolymers(model: Model): void {
  if (linked.has(model)) return;
  linked.add(model);
  const { atoms, residueAtomSegments, chainAtomSegments } = model.atomicHierarchy;
  const { x, y, z } = model.atomicConformation;
  const { label_atom_id: names, label_alt_id: alternates, type_symbol: elements } = atoms;
  const given = StructConn.Provider.get(model);
  const flags = BondType.fromNames(['covalent', 'computed']);
  const byAtomIndex = new Map<ElementIndex, readonly StructConn.Entry[]>(given?.byAtomIndex);

  const isMissing = (a: ElementIndex, b: ElementIndex) => {
    const [altA, altB] = [alternates.value(a), alternates.value(b)];
    if (altA && altB && altA !== altB) return false;
    const distance = Math.hypot(x[a]! - x[b]!, y[a]! - y[b]!, z[a]! - z[b]!);
    if (distance >= MAX_LINK) return false;
    const [idA, idB] = [getElementIdx(elements.value(a)), getElementIdx(elements.value(b))];
    return (
      distance > getPairingThreshold(idA, idB, getElementThreshold(idA), getElementThreshold(idB))
    );
  };

  let found = false;
  const add = (partnerA: StructConn.Entry['partnerA'], partnerB: StructConn.Entry['partnerB']) => {
    const [a, b] = [partnerA.atomIndex, partnerB.atomIndex];
    const distance = Math.hypot(x[a]! - x[b]!, y[a]! - y[b]!, z[a]! - z[b]!);
    const entry = { rowIndex: -1, distance, order: 1, flags, partnerA, partnerB };
    for (const atom of [a, b]) byAtomIndex.set(atom, [...(byAtomIndex.get(atom) ?? []), entry]);
    found = true;
  };

  const { offsets, index: residueOf } = residueAtomSegments;
  const { index: chainOf } = chainAtomSegments;
  let ends: ElementIndex[] = [];
  for (let residue = 0 as ResidueIndex; residue < residueAtomSegments.count; residue++) {
    const first = offsets[residue]!;
    const previousEnds = residue > 0 && chainOf[first] === chainOf[first - 1] ? ends : [];
    ends = [];
    for (let atom = first; atom < offsets[residue + 1]!; atom++) {
      const name = names.value(atom);
      if (name === 'C' || name === "O3'") ends.push(atom);
      if (name !== 'N' && name !== 'P') continue;
      for (const end of previousEnds) {
        const previous = residueOf[end]!;
        // The file lists a connection between these residues, which Mol* uses instead.
        if (given?.residueCantorPairs.has(sortedCantorPairing(previous, residue))) continue;
        if (!isMissing(end, atom)) continue;
        add(
          { residueIndex: previous, atomIndex: end, symmetry: '' },
          { residueIndex: residue, atomIndex: atom, symmetry: '' },
        );
      }
    }
  }
  if (!found) return;

  // Only the lookup that bonds are worked out from: `entries` lists what is in the file.
  StructConn.Provider.set(model, {
    data: given?.data ?? Table.ofUndefinedColumns(mmCIF_Schema.struct_conn, 0),
    entries: given?.entries ?? [],
    residueCantorPairs: given?.residueCantorPairs ?? new Set(),
    byAtomIndex: byAtomIndex as StructConn['byAtomIndex'],
  });
}

/** A bond between two atoms of a model. */
export interface Link {
  readonly a: ElementIndex;
  readonly b: ElementIndex;
  readonly order: number;
  readonly flag: BondType.Flag;
}

/** All bonds of a structure that has each atom once. */
export function linksIn(structure: Structure): Link[] {
  const links: Link[] = [];
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    const { a, b, edgeProps } = unit.bonds;
    for (let i = 0; i < a.length; i++) {
      const [from, to] = [unit.elements[a[i]!]!, unit.elements[b[i]!]!];
      if (from >= to) continue;
      links.push({ a: from, b: to, order: edgeProps.order[i]!, flag: edgeProps.flags[i]! });
    }
  }
  for (const { unitA, unitB, indexA, indexB, props } of structure.interUnitBonds.edges) {
    const [from, to] = [
      structure.unitMap.get(unitA)!.elements[indexA]!,
      structure.unitMap.get(unitB)!.elements[indexB]!,
    ];
    if (from < to) links.push({ a: from, b: to, order: props.order, flag: props.flag });
  }
  return links;
}

/**
 * Give models of the same atoms these bonds, however far apart those are in them. Mol* would find
 * other ones in each of a number of shapes.
 */
export function bind(models: readonly Model[], links: readonly Link[]): void {
  const { atomSourceIndex: source } = models[0]!.atomicHierarchy;
  // The file can have numbers for atoms that were left out.
  let count = 0;
  for (let i = 0; i < source.rowCount; i++) count = Math.max(count, source.value(i) + 1);
  const column = (value: (link: Link) => number) => Column.ofIntArray(links.map(value));
  const same = {
    indexA: column(({ a }) => source.value(a)),
    indexB: column(({ b }) => source.value(b)),
    order: column(({ order }) => order),
    flag: column(({ flag }) => flag) as Column<BondType.Flag>,
  };
  for (const model of models) {
    const { x, y, z } = model.atomicConformation;
    const lengths = links.map(({ a, b }) =>
      Math.hypot(x[a]! - x[b]!, y[a]! - y[b]!, z[a]! - z[b]!),
    );
    const pairs = { ...same, distance: Column.ofFloatArray(lengths) };
    IndexPairBonds.Provider.set(model, IndexPairBonds.fromData({ pairs, count }));
    linked.add(model);
  }
}
