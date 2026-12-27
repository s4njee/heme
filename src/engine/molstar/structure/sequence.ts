import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import {
  type ElementIndex,
  type Model,
  type Structure,
  StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import type { SequenceChain, SequenceLook, SequenceResidue } from '../../types';
import { colorOf } from './colors';
import type { Flags } from './flags';
import { isStandard, letterOf, moleculeType, parentOf, secondaryStructure } from './residues';

/** The rows of the sequence viewer, and what is needed to colour them. */
export interface Sequences {
  readonly structure: Structure;
  readonly chains: readonly SequenceChain[];
  /** A unit that each residue of the model is in, or none if it isn't in the structure. */
  readonly unitOf: readonly (Unit.Atomic | undefined)[];
}

/** What is known about one position while a chain is put together. */
type Position = SequenceResidue | 'removed';

/** More than this is a jump in the numbering, rather than residues that weren't seen. */
const LONGEST_GAP = 500;

export function sequencesOf(structure: Structure): Sequences {
  const model = structure.models[0]!;
  const { atoms, residues, chains, residueAtomSegments, chainAtomSegments, index } =
    model.atomicHierarchy;
  const { offsets } = residueAtomSegments;
  const unitOf: (Unit.Atomic | undefined)[] = new Array(residues._rowCount);
  for (const unit of structure.units) {
    if (!Unit.isAtomic(unit)) continue;
    let last = -1;
    for (let i = 0; i < unit.elements.length; i++) {
      const element = unit.elements[i]!;
      const residue = unit.residueIndex[element]!;
      if (residue !== last) unitOf[residue] ??= unit;
      last = residue;
    }
  }

  const describe = (residue: number, kind: SequenceResidue['kind']): SequenceResidue => {
    const start = offsets[residue]!;
    const name = atoms.auth_comp_id.value(start as ElementIndex);
    const component = atoms.label_comp_id.value(start as ElementIndex);
    const number = `${residues.auth_seq_id.value(residue)}${residues.pdbx_PDB_ins_code.value(residue)}`;
    const modified = kind === 'residue' && !isStandard(component);
    const parent = modified ? (parents.get(component) ?? parentOf(component)) : undefined;
    return {
      code: kind === 'residue' ? letterOf(parent ?? component) : '',
      name,
      number,
      kind: modified ? 'modified' : kind,
      ...(parent && { parent }),
      start,
      end: offsets[residue + 1]!,
    };
  };

  const { parents, numbers, complete } = listedIn(model);
  const rows = new Map<
    string,
    {
      polymer: SequenceResidue[];
      others: SequenceResidue[];
      first: number;
      type: SequenceChain['type'];
      description: string;
    }
  >();
  const { data: entities } = model.entities;
  const location = StructureElement.Location.create(structure);

  for (let chain = 0; chain < chains._rowCount; chain++) {
    const entity = index.getEntityFromChain(chain as never);
    const type = entities.type.value(entity);
    if (type === 'water') continue;
    const from = residueAtomSegments.index[chainAtomSegments.offsets[chain]!]!;
    const to = residueAtomSegments.index[chainAtomSegments.offsets[chain + 1]! - 1]! + 1;
    let present = -1;
    for (let r: number = from; r < to && present < 0; r++) if (unitOf[r]) present = r;
    if (present < 0) continue;

    const id = chains.auth_asym_id.value(chain);
    let row = rows.get(id);
    if (!row) {
      row = { polymer: [], others: [], first: Infinity, type: null, description: '' };
      rows.set(id, row);
    }
    location.unit = unitOf[present]!;
    location.element = firstAtomIn(location.unit as Unit.Atomic, present);
    row.first = Math.min(row.first, Props.atom.sourceIndex(location));

    if (type !== 'polymer') {
      for (let r: number = from; r < to; r++) {
        if (!unitOf[r]) continue;
        row.others.push(describe(r, offsets[r + 1]! - offsets[r]! === 1 ? 'ion' : 'ligand'));
      }
      continue;
    }

    if (row.polymer.length === 0) {
      const molecule = moleculeType(location);
      row.type = molecule === 'dna' || molecule === 'rna' ? molecule : 'protein';
      row.description = entities.pdbx_description.value(entity).join(', ');
    }
    // By position in the sequence. Where the file has a choice of residue, the first one stands
    // for all, which come right after it.
    const seen = new Map<number, Position>();
    for (let r: number = from; r < to; r++) {
      const place = residues.label_seq_id.value(r);
      const before = seen.get(place);
      if (!unitOf[r]) {
        if (!before) seen.set(place, 'removed');
      } else if (!before || before === 'removed') seen.set(place, describe(r, 'residue'));
      else seen.set(place, { ...before, end: offsets[r + 1]! });
    }
    const label = chains.label_asym_id.value(chain);
    const whole = complete ? model.sequence.byEntityKey[entity]?.sequence : undefined;
    const positions: Position[] = [];
    if (whole) {
      const placed = new Set<number>();
      for (let i = 0; i < whole.length; i++) {
        const place = whole.seqId.value(i);
        placed.add(place);
        const known = seen.get(place);
        if (known) positions.push(known);
        else {
          const component = whole.compId.value(i);
          const parent = parents.get(component) ?? parentOf(component);
          positions.push({
            code: letterOf(parent ?? component),
            name: component,
            number: numbers.get(`${label}/${place}`) ?? '',
            kind: 'missing',
            start: -1,
            end: -1,
          });
        }
      }
      for (const [place, position] of seen) if (!placed.has(place)) positions.push(position);
    } else positions.push(...seen.values());
    row.polymer.push(...(whole ? numbered(positions) : bridged(positions, model)));
  }

  const found = [...rows]
    // Chains with a polymer come first, in the order of the file, as in the object panel.
    .sort(([, a], [, b]) => Number(!a.type) - Number(!b.type) || a.first - b.first)
    .map(([id, { polymer, others, type, description }]): SequenceChain => {
      return { id, type, description, polymer: polymer.length, residues: [...polymer, ...others] };
    });
  return { structure, chains: found, unitOf };
}

function firstAtomIn(unit: Unit.Atomic, residue: number): ElementIndex {
  const { elements, residueIndex } = unit;
  let at = 0;
  while (residueIndex[elements[at]!] !== residue) at++;
  return elements[at]!;
}

/** What the file says about residues beyond their atoms. */
function listedIn(model: Model): {
  /** What modified residues were made from. */
  parents: Map<string, string>;
  /** Author numbers of residues that weren't seen, by chain and place in the sequence. */
  numbers: Map<string, string>;
  /** Whether it lists the sequence that was studied, and not only what was seen of it. */
  complete: boolean;
} {
  const parents = new Map<string, string>();
  const numbers = new Map<string, string>();
  if (!MmcifFormat.is(model.sourceData)) return { parents, numbers, complete: false };
  const { db } = model.sourceData.data;
  const { pdbx_struct_mod_residue: changes, pdbx_unobs_or_zero_occ_residues: unseen } = db;
  for (let i = 0; i < changes._rowCount; i++) {
    // Sugars on a residue are listed too, without a parent.
    const parent = changes.parent_comp_id.value(i);
    if (parent) parents.set(changes.label_comp_id.value(i), parent);
  }
  for (let i = 0; i < unseen._rowCount; i++) {
    const number = `${unseen.auth_seq_id.value(i)}${unseen.PDB_ins_code.value(i)}`;
    if (unseen.auth_seq_id.valueKind(i) !== 0) continue;
    numbers.set(`${unseen.label_asym_id.value(i)}/${unseen.label_seq_id.value(i)}`, number);
  }
  return { parents, numbers, complete: db.entity_poly_seq._rowCount > 0 };
}

/**
 * Leaves out what was removed, and gaps next to it, which mean nothing any more. Gaps that the file
 * gives no numbers for get them from the residues around them.
 */
function numbered(positions: readonly Position[]): SequenceResidue[] {
  const kept: SequenceResidue[] = [];
  let i = 0;
  while (i < positions.length) {
    const position = positions[i]!;
    if (position === 'removed') i++;
    else if (position.kind !== 'missing') {
      kept.push(position);
      i++;
    } else {
      let end = i;
      for (let next = positions[end]; next !== 'removed' && next?.kind === 'missing';) {
        next = positions[++end];
      }
      const [before, after] = [positions[i - 1], positions[end]];
      if (before !== 'removed' && after !== 'removed') {
        for (let at = i; at < end; at++) {
          const residue = positions[at] as SequenceResidue;
          const near = before ? parseInt(before.number, 10) + at - i + 1 : NaN;
          const ahead = after ? parseInt(after.number, 10) - (end - at) : NaN;
          const number = Number.isNaN(near) ? ahead : near;
          const guess = Number.isNaN(number) ? '' : String(number);
          kept.push(residue.number ? residue : { ...residue, number: guess });
        }
      }
      i = end;
    }
  }
  return kept;
}

/** The same without a sequence to compare with: a jump in the numbers where the chain is broken. */
function bridged(positions: readonly Position[], model: Model): SequenceResidue[] {
  const kept: SequenceResidue[] = [];
  let last: Position | undefined;
  for (const position of positions) {
    if (position !== 'removed') {
      if (last && last !== 'removed') {
        const [from, to] = [parseInt(last.number, 10), parseInt(position.number, 10)];
        const jump = to - from - 1;
        if (jump > 0 && jump <= LONGEST_GAP && isBroken(model, last, position)) {
          for (let number = from + 1; number < to; number++) {
            kept.push({
              code: '-',
              name: '',
              number: String(number),
              kind: 'missing',
              start: -1,
              end: -1,
            });
          }
        }
      }
      kept.push(position);
    }
    last = position;
  }
  return kept;
}

/** Ångströms between neighbours, from one alpha carbon or C4' to the next. */
const FARTHEST = { CA: 4.5, "C4'": 8 } as const;

function isBroken(model: Model, a: SequenceResidue, b: SequenceResidue): boolean {
  const { x, y, z } = model.atomicConformation;
  const [i, j] = [traceAtom(model, a), traceAtom(model, b)];
  const name = model.atomicHierarchy.atoms.label_atom_id.value(i as ElementIndex);
  const limit = FARTHEST[name as keyof typeof FARTHEST] ?? FARTHEST["C4'"];
  return Math.hypot(x[i]! - x[j]!, y[i]! - y[j]!, z[i]! - z[j]!) > limit;
}

/** The atom whose colour stands for the residue, as in a cartoon. */
function traceAtom({ atomicHierarchy }: Model, { start, end }: SequenceResidue): number {
  const { label_atom_id: names } = atomicHierarchy.atoms;
  for (let atom = start; atom < end; atom++) {
    const name = names.value(atom as ElementIndex);
    if (name === 'CA' || name === "C4'") return atom;
  }
  return start;
}

/** The colours, selected residues and secondary structure of one chain, as they are now. */
export function lookOf(
  { structure, unitOf }: Sequences,
  { residues, polymer }: SequenceChain,
  selected: Flags | undefined,
): SequenceLook {
  const model = structure.models[0]!;
  const { index } = model.atomicHierarchy.residueAtomSegments;
  const copies = [...(selected?.values() ?? [])];
  const location = StructureElement.Location.create(structure);
  const colors = new Uint32Array(residues.length);
  const marked = new Uint8Array(residues.length);
  let secondary = '';
  residues.forEach((residue, i) => {
    const { start, end, kind } = residue;
    const unit = kind === 'missing' ? undefined : unitOf[index[start as ElementIndex]!];
    if (!unit) {
      if (i < polymer) secondary += '-';
      return;
    }
    // One element's colour would say little about a ligand, but its carbons' does.
    colors[i] = colorOf(model, traceAtom(model, residue) as ElementIndex, false);
    marked[i] = copies.some((flags) => flags.subarray(start, end).includes(1)) ? 1 : 0;
    if (i >= polymer) return;
    location.unit = unit;
    location.element = start as ElementIndex;
    secondary += secondaryStructure(location) || ' ';
  });
  return { colors, selected: marked, secondary };
}

/** Another state usually has the same residues, and then nothing has to be laid out again. */
export function isSameSequence(a: SequenceChain, b: SequenceChain): boolean {
  return (
    a.id === b.id &&
    a.type === b.type &&
    a.description === b.description &&
    a.polymer === b.polymer &&
    a.residues.length === b.residues.length &&
    a.residues.every((residue, i) => {
      const other = b.residues[i]!;
      return (
        residue.start === other.start &&
        residue.end === other.end &&
        residue.kind === other.kind &&
        residue.name === other.name &&
        residue.number === other.number
      );
    })
  );
}
