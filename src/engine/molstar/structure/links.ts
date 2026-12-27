import { StructConn } from 'molstar/lib/mol-model-formats/structure/property/bonds/struct_conn';
import { mmCIF_Schema } from 'molstar/lib/mol-io/reader/cif/schema/mmcif';
import { Table } from 'molstar/lib/mol-data/db';
import { sortedCantorPairing } from 'molstar/lib/mol-data/util';
import type { ElementIndex, Model, ResidueIndex } from 'molstar/lib/mol-model/structure';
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
