import { type Structure, StructureProperties as Props } from 'molstar/lib/mol-model/structure';
import type { SelectionSummary } from '../../types';
import { Atoms } from './atoms';
import type { Matches } from './carry-over';
import { carryFlags, type Flags, flaggedIn, flagsOf, isFlagged } from './flags';

export interface SavedSelections {
  readonly active: string | null;
  readonly sets: ReadonlyMap<string, ReadonlyMap<string, Flags>>;
}

/**
 * Sets of atoms with names. Each is kept as flags for the atoms of an object's model, so that it
 * can move along to another state or assembly.
 */
export class NamedSelections {
  private readonly sets = new Map<string, Map<string, Flags>>();
  /** The one that is marked in the 3D view. */
  active: string | null = null;

  save(): SavedSelections {
    return { active: this.active, sets: new Map([...this.sets].map(([k, v]) => [k, new Map(v)])) };
  }

  restore({ active, sets }: SavedSelections): void {
    this.sets.clear();
    for (const [name, parts] of sets) this.sets.set(name, new Map(parts));
    this.active = active;
  }

  names(): string[] {
    return [...this.sets.keys()];
  }

  has(name: string): boolean {
    return this.sets.has(name);
  }

  set(name: string, parts: Iterable<{ object: string; atoms: Atoms }>): void {
    const flags = Array.from(parts, ({ object, atoms }) => [object, flagsOf(atoms)] as const);
    this.sets.set(name, new Map(flags));
    this.active = name;
  }

  delete(name: string): boolean {
    if (this.active === name) this.active = null;
    return this.sets.delete(name);
  }

  /** The atoms that `structure`, which is what `object` shows now, has of a selection. */
  atomsOf(name: string, object: string, structure: Structure): Atoms {
    const flags = this.sets.get(name)?.get(object);
    if (!flags) return Atoms.none(structure);
    return flaggedIn(structure, flags);
  }

  /** Whether the first of `atoms`, which are part of `object`, is in the marked selection. */
  isActive(object: string, atoms: Atoms): boolean {
    const flags = this.activeIn(object);
    const first = flags && Atoms.getFirstLocation(atoms);
    return !!first && isFlagged(flags, first.unit, first.element);
  }

  /** What the marked selection has of an object. */
  activeIn(object: string): Flags | undefined {
    return this.active === null ? undefined : this.sets.get(this.active)?.get(object);
  }

  rename(name: string, to: string): void {
    this.replace(name, to, this.sets);
    if (this.active === name) this.active = to;
  }

  renameObject(name: string, to: string): void {
    for (const parts of this.sets.values()) this.replace(name, to, parts);
  }

  /** Keeps its place in the list. */
  private replace<T>(name: string, to: string, map: Map<string, T>): void {
    const entries = [...map];
    map.clear();
    for (const [key, value] of entries) map.set(key === name ? to : key, value);
  }

  /** An object is gone, or stands for something else now. */
  forget(object: string): void {
    for (const [name, parts] of this.sets) {
      if (parts.delete(object) && parts.size === 0) this.delete(name);
    }
  }

  /** An object shows another structure. See `carryFlags`. */
  carry(object: string, matches: Matches, to: Structure, sameCopies = false): void {
    for (const parts of this.sets.values()) {
      const flags = parts.get(object);
      if (flags) parts.set(object, carryFlags(flags, matches, to, sameCopies));
    }
  }
}

export function measure(parts: readonly Atoms[]): Omit<SelectionSummary, 'name' | 'active'> {
  let atoms = 0;
  let residues = 0;
  let chains = 0;
  for (const part of parts) {
    const [seenResidues, seenChains] = [new Set<string>(), new Set<string>()];
    let last = '';
    Atoms.forEachLocation(part, (location) => {
      atoms++;
      const copy = location.unit.conformation.operator.name;
      const residue = `${copy}/${location.unit.id}/${Props.residue.key(location)}`;
      if (residue === last) return;
      last = residue;
      seenResidues.add(residue);
      seenChains.add(`${copy}/${Props.chain.auth_asym_id(location)}`);
    });
    residues += seenResidues.size;
    chains += seenChains.size;
  }
  return { atoms, residues, chains };
}
