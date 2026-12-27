import {
  type Structure,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { OrderedSet } from 'molstar/lib/mol-data/int';
import { value } from '../../../selection/pick';
import type { ChainSummary, PartSummary } from '../../types';
import type { Atoms, AtomClass } from './atoms';
import { Atoms as Loci } from './atoms';
import { moleculeType } from './residues';

type Part = Omit<PartSummary, 'shown'>;

/** What a structure is made of, and which part each atom of its model belongs to. */
export interface Parts {
  readonly chains: readonly { readonly id: string; readonly parts: readonly number[] }[];
  readonly parts: readonly Part[];
  readonly partOf: Int32Array;
}

const POLYMERS = { protein: 'Protein', dna: 'DNA', rna: 'RNA' } as const;
const ORDER: readonly AtomClass[] = ['polymer', 'ligand', 'ion', 'water'];

export function partsOf(structure: Structure, classes: Record<AtomClass, Atoms>): Parts {
  const model = structure.models[0]!;
  const partOf = new Int32Array(model.atomicHierarchy.atoms._rowCount).fill(-1);
  const found: (Omit<Part, 'residues' | 'selection'> & {
    chain: string;
    component: string;
    residues: Set<number>;
  })[] = [];
  const places = new Map<string, number>();
  const chains = new Map<string, { parts: number[]; first: number; components: Set<string> }>();

  for (const kind of ORDER) {
    Loci.forEachLocation(classes[kind], (location) => {
      const { unit, element } = location;
      if (!Unit.isAtomic(unit) || partOf[element]! >= 0) return;
      const id = Props.chain.auth_asym_id(location);
      const component = Props.atom.auth_comp_id(location);
      let chain = chains.get(id);
      if (!chain) {
        chains.set(id, (chain = { parts: [], first: Infinity, components: new Set() }));
      }
      chain.first = Math.min(chain.first, Props.atom.sourceIndex(location));
      if (kind === 'polymer') chain.components.add(component);
      const key = [id, kind, kind === 'ligand' || kind === 'ion' ? component : ''].join('/');
      let place = places.get(key);
      if (place === undefined) {
        places.set(key, (place = found.length));
        chain.parts.push(place);
        const type = moleculeType(location);
        const label =
          kind === 'polymer'
            ? type in POLYMERS
              ? POLYMERS[type as keyof typeof POLYMERS]
              : 'Polymer'
            : kind === 'water'
              ? 'Water'
              : component;
        found.push({ kind, label, chain: id, component, residues: new Set() });
      }
      partOf[element] = place;
      found[place]!.residues.add(unit.residueIndex[element]!);
    });
  }

  const parts = found.map(({ kind, label, chain, component, residues }): Part => {
    const within = `chain ${value(chain)}`;
    // An amino acid can be a ligand as well as part of the protein.
    const free = chains.get(chain)!.components.has(component) ? ' and not polymer' : '';
    const selection = {
      polymer: `${within} and polymer`,
      water: `${within} and solvent`,
      ligand: `${within} and resn ${value(component)}${free}`,
      ion: `${within} and resn ${value(component)}${free}`,
    }[kind];
    return { kind, label, residues: residues.size, selection };
  });
  return {
    chains: [...chains]
      // Chains with a polymer come first, in the order of the file.
      .sort(([, a], [, b]) => {
        const small = (chain: typeof a) => (chain.components.size > 0 ? 0 : 1);
        return small(a) - small(b) || a.first - b.first;
      })
      .map(([id, chain]) => ({ id, parts: chain.parts })),
    parts,
    partOf,
  };
}

/** `drawn` is what can be seen, whichever representation it is in. */
export function describeParts(
  { chains, parts, partOf }: Parts,
  drawn: readonly Atoms[],
): ChainSummary[] {
  const shown = new Uint8Array(parts.length);
  for (const { elements } of drawn) {
    for (const { unit, indices } of elements) {
      if (!Unit.isAtomic(unit)) continue;
      OrderedSet.forEach(indices, (i) => {
        const part = partOf[unit.elements[i]!]!;
        if (part >= 0) shown[part] = 1;
      });
    }
  }
  return chains.map(({ id, parts: places }) => ({
    id,
    selection: `chain ${value(id)}`,
    parts: places.map((place) => ({ ...parts[place]!, shown: shown[place] === 1 })),
  }));
}
