import { OrderedSet, SortedArray } from 'molstar/lib/mol-data/int';
import { type Structure, StructureElement, Unit } from 'molstar/lib/mol-model/structure';
import { BondType } from 'molstar/lib/mol-model/structure/model/types';
import { Atoms } from './atoms';

/** One flag per atom: 1 when it is selected. */
export type Mask = Uint8Array;

/** A run of atoms that belong to one Mol* unit. */
export interface Block {
  readonly object: number;
  readonly unit: Unit;
  /** Index of the block's first atom. */
  readonly start: number;
  readonly end: number;
  /** Added to the residue indices of the unit's model to make them unique. */
  readonly residues: number;
}

/**
 * The atoms of several structures, numbered in one sequence, so that selections can be plain
 * arrays of flags and can reach from one object to another.
 */
export class AtomSpace {
  readonly blocks: readonly Block[];
  readonly size: number;
  readonly residueCount: number;
  private readonly blockByUnit: readonly ReadonlyMap<number, Block>[];
  private positions?: Float32Array;

  constructor(readonly structures: readonly Structure[]) {
    const blocks: Block[] = [];
    let start = 0;
    let residueCount = 0;
    this.blockByUnit = structures.map((structure, object) => {
      const byUnit = new Map<number, Block>();
      // The same model can appear several times in an assembly, each copy with its own residues.
      const copies = new Map<string, number>();
      for (const unit of structure.units) {
        const copy = `${unit.model.id}/${unit.conformation.operator.name}`;
        let residues = copies.get(copy);
        if (residues === undefined) {
          residues = residueCount;
          residueCount += unit.model.atomicHierarchy.residues._rowCount;
          copies.set(copy, residues);
        }
        const end = start + unit.elements.length;
        const block = { object, unit, start, end, residues };
        blocks.push(block);
        byUnit.set(unit.id, block);
        start = end;
      }
      return byUnit;
    });
    this.blocks = blocks;
    this.size = start;
    this.residueCount = residueCount;
  }

  none(): Mask {
    return new Uint8Array(this.size);
  }

  /** x, y, z of every atom. */
  coordinates(): Float32Array {
    if (this.positions) return this.positions;
    const positions = new Float32Array(this.size * 3);
    for (const { unit, start } of this.blocks) {
      const at = unit.conformation;
      for (let i = 0; i < unit.elements.length; i++) {
        const element = unit.elements[i]!;
        positions[(start + i) * 3] = at.x(element);
        positions[(start + i) * 3 + 1] = at.y(element);
        positions[(start + i) * 3 + 2] = at.z(element);
      }
    }
    return (this.positions = positions);
  }

  /** Atoms bonded to `atom`. `chemical` leaves out metal coordination between residues. */
  forEachNeighbor(atom: number, visit: (neighbor: number) => void, chemical = false): void {
    const block = this.blockOf(atom);
    const { unit } = block;
    if (!Unit.isAtomic(unit)) return;
    const index = (atom - block.start) as StructureElement.UnitIndex;
    const residue = this.residueOf(block, atom);

    const { offset, b, edgeProps } = unit.bonds;
    for (let edge = offset[index]!; edge < offset[index + 1]!; edge++) {
      const neighbor = block.start + b[edge]!;
      const flags = edgeProps.flags[edge]!;
      if (follows(flags, chemical, this.residueOf(block, neighbor) === residue)) visit(neighbor);
    }
    const between = this.structures[block.object]!.interUnitBonds;
    for (const pair of between.getConnectedUnits(unit.id)) {
      const other = this.blockByUnit[block.object]!.get(pair.unitB);
      if (!other) continue;
      for (const { indexB, props } of pair.getEdges(index)) {
        if (follows(props.flag, chemical, false)) visit(other.start + indexB);
      }
    }
  }

  /** A number for the atom's residue, unique among all the objects; -1 for coarse models. */
  residueOf(block: Block, atom: number): number {
    const { unit } = block;
    if (!Unit.isAtomic(unit)) return -1;
    return block.residues + unit.residueIndex[unit.elements[atom - block.start]!]!;
  }

  toMask(sets: readonly { object: number; atoms: Atoms }[]): Mask {
    const mask = this.none();
    for (const { object, atoms } of sets) {
      for (const { unit, indices } of atoms.elements) {
        const block = this.blockByUnit[object]!.get(unit.id);
        if (block) OrderedSet.forEach(indices, (i) => void (mask[block.start + i] = 1));
      }
    }
    return mask;
  }

  /** The selected atoms of each structure. */
  toAtoms(mask: Mask): Atoms[] {
    const elements = this.structures.map(
      () => [] as { unit: Unit; indices: OrderedSet<StructureElement.UnitIndex> }[],
    );
    for (const { object, unit, start, end } of this.blocks) {
      const indices: number[] = [];
      for (let atom = start; atom < end; atom++) if (mask[atom]) indices.push(atom - start);
      if (indices.length === 0) continue;
      const sorted = SortedArray.ofSortedArray<StructureElement.UnitIndex>(indices);
      elements[object]!.push({ unit, indices: OrderedSet.ofSortedArray(sorted) });
    }
    return this.structures.map((structure, object) => Atoms(structure, elements[object]!));
  }

  private blockOf(atom: number): Block {
    let low = 0;
    let high = this.blocks.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (atom < this.blocks[middle]!.end) high = middle;
      else low = middle + 1;
    }
    return this.blocks[low]!;
  }
}

const HYDROGEN_BOND = BondType.fromName('hydrogen-bond');

function follows(flags: number, chemical: boolean, sameResidue: boolean): boolean {
  if (BondType.isCovalent(flags)) return true;
  if (flags & HYDROGEN_BOND) return false;
  return !chemical || sameResidue;
}
