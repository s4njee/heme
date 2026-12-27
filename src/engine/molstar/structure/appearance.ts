import { type Structure, StructureProperties as Props } from 'molstar/lib/mol-model/structure';
import type { AppearanceLayer, Representation } from '../../types';
import { Atoms, type AtomClass } from './atoms';
import { paintsIn } from './colors';

/** More than this are better described by how many there are. */
const MOST_NAMED = 6;

/** These run along chains, whatever else they were asked for. */
const ALONG_CHAINS: ReadonlySet<Representation> = new Set(['cartoon', 'ribbon']);

export function appearanceOf(
  structure: Structure,
  classes: Record<AtomClass, Atoms>,
  shown: Iterable<readonly [Representation, Atoms]>,
): AppearanceLayer[] {
  const paints = paintsIn(structure);
  const whole = residuesOf(classes.polymer);
  const layers: AppearanceLayer[] = [];
  for (const [representation, all] of shown) {
    if (representation === 'labels') continue;
    const atoms = ALONG_CHAINS.has(representation) ? Atoms.intersect(all, classes.polymer) : all;
    if (Atoms.isEmpty(atoms)) continue;
    const residues = residuesOf(Atoms.intersect(atoms, classes.polymer));
    const small = [classes.ligand, classes.ion].map((some) => Atoms.intersect(atoms, some));
    const colorings = paints
      .map(({ paint, atoms: painted }) => ({
        coloring: paint.coloring,
        count: Atoms.size(Atoms.intersect(painted, atoms)),
      }))
      .filter(({ count }) => count > 0)
      .sort((a, b) => b.count - a.count);
    layers.push({
      representation,
      // One or two at the ends of chains are often left out, such as those without a trace.
      polymer: residues.size === 0 ? 'none' : residues.size >= whole.size * 0.98 ? 'all' : 'some',
      residues: residues.size <= MOST_NAMED ? [...residues.values()] : [],
      ligands: [...new Set(small.flatMap((some) => [...componentsOf(some)]))],
      waters: !Atoms.isEmpty(Atoms.intersect(atoms, classes.water)),
      colorings: colorings.map(({ coloring }) => coloring),
    });
  }
  return layers;
}

/** By chain and number, so that the copies in an assembly count once. */
function residuesOf(atoms: Atoms): Map<string, string> {
  const residues = new Map<string, string>();
  Atoms.forEachLocation(atoms, (location) => {
    const [chain, number] = [
      Props.chain.auth_asym_id(location),
      Props.residue.auth_seq_id(location),
    ];
    const key = `${chain}/${number}${Props.residue.pdbx_PDB_ins_code(location)}`;
    if (!residues.has(key)) residues.set(key, `${Props.atom.auth_comp_id(location)} ${number}`);
  });
  return residues;
}

function componentsOf(atoms: Atoms): Set<string> {
  const ids = new Set<string>();
  Atoms.forEachLocation(atoms, (location) => void ids.add(Props.atom.auth_comp_id(location)));
  return ids;
}
