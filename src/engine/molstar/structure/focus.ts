import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import {
  type ElementIndex,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import {
  EngineError,
  type FlatDrawing,
  type FocusResidue,
  type InteractionKind,
  type LigandDiagram,
} from '../../types';
import { describeBalls, sumByOwner } from './accessibility';
import type { AreaJob } from './area';
import { Atoms } from './atoms';
import type { InteractionSet } from './interaction-sets';
import { chemistryOf, type Found } from './interactions';
import { layOut, smallRings } from './ligand-layout';
import { neighbours, type Spot } from './measurements';
import { isHydrogen } from './peculiarities';
import {
  locationOf,
  type NamedPlace,
  type ResidueAtoms,
  residueKey,
  residuesIn,
} from './residue-list';

export interface Focus {
  readonly kind: 'ligand' | 'interface';
  readonly titles: readonly string[];
  readonly selections: readonly string[];
  /** The ligand and all that could be around it, or both sides of an interface. */
  readonly set: InteractionSet;
  /** With keys, to tell which residues belong with what was found. */
  readonly residues: readonly (FocusResidue & { readonly key: string })[];
  readonly buried: number | null;
}

/** To count as around a ligand, in ångströms between heavy atoms. */
const AROUND = 4;
/** To look for the closest atom of the other side of an interface. */
const ACROSS = 10;
/** Å². Less than that is noise. */
const BURIED = 1;
/** More would not fit on paper, and isn't a ligand. */
const LARGEST = 250;

interface Near extends Pick<ResidueAtoms, 'key' | 'ref'> {
  readonly distance: number;
}

/** The residues of `from` with an atom near `to`, and how near. */
function near(from: readonly NamedPlace[], to: readonly NamedPlace[], reach: number): Near[] {
  const spots = heavySpots(residuesIn(to));
  const around = neighbours(spots, reach);
  return residuesIn(from).flatMap((residue) => {
    let distance = Infinity;
    for (const { at } of heavySpots([residue])) {
      for (const other of around(at)) distance = Math.min(distance, Vec3.distance(at, other.at));
    }
    return distance <= reach ? [{ key: residue.key, ref: residue.ref, distance }] : [];
  });
}

function heavySpots(residues: readonly ResidueAtoms[]): { at: Vec3 }[] {
  return residues.flatMap(({ unit, atoms }) => {
    const symbols = unit.model.atomicHierarchy.atoms.type_symbol;
    return atoms
      .filter((atom) => !isHydrogen(String(symbols.value(atom))))
      .map((atom) => ({ at: unit.conformation.position(atom, Vec3()) }));
  });
}

type KindsByResidue = ReadonlyMap<string, ReadonlySet<InteractionKind>>;

function kindsByResidue(
  found: readonly Found[],
  locate: (spot: Spot) => { unit: Unit; element: ElementIndex } | null,
): KindsByResidue {
  const kinds = new Map<string, Set<InteractionKind>>();
  for (const { kind, ends } of found) {
    for (const [spot] of ends) {
      const at = spot && locate(spot);
      if (!at || !Unit.isAtomic(at.unit)) continue;
      const key = residueKey(spot.object, at.unit, at.element);
      const known = kinds.get(key);
      if (known) known.add(kind);
      else kinds.set(key, new Set([kind]));
    }
  }
  return kinds;
}

type Locate = Parameters<typeof kindsByResidue>[1];

/** The residues within reach of a ligand. Waters count only if they are held by it. */
export function pocketOf(
  ligand: readonly NamedPlace[],
  rest: readonly NamedPlace[],
  found: readonly Found[],
  locate: Locate,
): Focus['residues'] {
  const kinds = kindsByResidue(found, locate);
  return near(rest, ligand, ACROSS)
    .filter(({ key, ref, distance }) => {
      const does = kinds.get(key);
      return does ? true : distance <= AROUND && !/^(HOH|DOD|WAT)$/.test(ref.residueName);
    })
    .sort((a, b) => a.distance - b.distance)
    .map(({ key, ref, distance }) => ({
      ...ref,
      key,
      distance,
      kinds: [...(kinds.get(key) ?? [])],
      side: 0,
      buried: 0,
    }));
}

/** The residues on both sides of an interface, with what each loses to the other side. */
export async function interfaceOf(
  sides: readonly [readonly NamedPlace[], readonly NamedPlace[]],
  found: readonly Found[],
  locate: Locate,
  areasOf: (job: AreaJob) => Promise<ArrayLike<number>>,
): Promise<{ residues: Focus['residues']; buried: number }> {
  const [ours, theirs] = sides.map((places) => residuesIn(places)) as [
    ResidueAtoms[],
    ResidueAtoms[],
  ];
  const measure = async (residues: readonly ResidueAtoms[]) => {
    const { job, owners } = describeBalls(residues);
    return sumByOwner(await areasOf(job), owners, residues.length);
  };
  const [one, other, together] = await Promise.all([
    measure(ours),
    measure(theirs),
    measure([...ours, ...theirs]),
  ]);
  const alone = [...one, ...other];
  const kinds = kindsByResidue(found, locate);
  const distances = new Map(
    [...near(sides[0], sides[1], ACROSS), ...near(sides[1], sides[0], ACROSS)].map(
      ({ key, distance }) => [key, distance],
    ),
  );
  let buried = 0;
  const residues = [...ours, ...theirs].flatMap(({ key, ref }, i) => {
    const lost = Math.max(0, alone[i]! - together[i]!);
    buried += lost;
    const does = kinds.get(key);
    if (lost < BURIED && !does) return [];
    return [
      {
        ...ref,
        key,
        distance: distances.get(key) ?? Infinity,
        kinds: [...(does ?? [])],
        side: (i < ours.length ? 0 : 1) as 0 | 1,
        buried: lost,
      },
    ];
  });
  return { residues, buried };
}

export interface Molecule {
  readonly place: NamedPlace;
  readonly atoms: readonly { readonly unit: Unit.Atomic; readonly atom: ElementIndex }[];
  readonly bonds: LigandDiagram['bonds'];
}

/** The heavy atoms of a ligand and their bonds. */
export function moleculeIn(place: NamedPlace): Molecule {
  const { structure } = place.atoms;
  const atoms: { unit: Unit.Atomic; atom: ElementIndex }[] = [];
  const numbers = new Map<string, number>();
  Atoms.forEachLocation(place.atoms, ({ unit, element }) => {
    if (!Unit.isAtomic(unit)) return;
    if (isHydrogen(String(unit.model.atomicHierarchy.atoms.type_symbol.value(element)))) return;
    if (!chemistryOf(unit.model).first[element]) return;
    numbers.set(`${unit.id}/${element}`, atoms.length);
    atoms.push({ unit, atom: element });
  });
  const bonds: LigandDiagram['bonds'][number][] = [];
  const add = (a: number, b: number | undefined, order: number, flag: number) => {
    if (b === undefined || a >= b) return;
    bonds.push({ a, b, order, aromatic: (flag & AROMATIC) !== 0 });
  };
  const { interUnitBonds, unitMap } = structure;
  atoms.forEach(({ unit, atom }, a) => {
    const { offset, b, edgeProps } = unit.bonds;
    const index = Array.prototype.indexOf.call(unit.elements, atom);
    for (let edge = offset[index]!; edge < offset[index + 1]!; edge++) {
      const other = numbers.get(`${unit.id}/${unit.elements[b[edge]!]}`);
      add(a, other, edgeProps.order[edge]!, edgeProps.flags[edge]!);
    }
    for (const edge of interUnitBonds.getEdgeIndices(index as never, unit.id)) {
      const { unitB, indexB, props } = interUnitBonds.edges[edge]!;
      const other = numbers.get(`${unitB}/${unitMap.get(unitB)!.elements[indexB]}`);
      add(a, other, props.order, props.flag);
    }
  });
  return { place, atoms, bonds };
}

/** Mol*'s flag for bonds of aromatic rings; its own name for it can't be imported. */
const AROMATIC = 16;

/** Refuses what isn't one ligand. */
export function checkLigand({ atoms, bonds }: Molecule, selection: string): void {
  if (atoms.length > LARGEST) {
    throw new EngineError(
      'cannot-analyse',
      `“${selection}” has ${atoms.length} atoms, which is more than a ligand. To see where two chains meet, use interface.`,
    );
  }
  const part = atoms.map((_, i) => i);
  const root = (i: number): number => (part[i] === i ? i : (part[i] = root(part[i]!)));
  for (const { a, b } of bonds) part[root(a)] = root(b);
  const count = new Set(atoms.map((_, i) => root(i))).size;
  const residues = new Set(atoms.map(({ unit, atom }) => residueKey(0, unit, atom))).size;
  // Atoms of one residue belong together, also where some weren't seen.
  if (count > 1 && residues > 1) {
    throw new EngineError(
      'cannot-analyse',
      `“${selection}” is ${residues === count ? count : 'more than one'} molecules. Choose one of them.`,
    );
  }
}

export function withoutKeys(residues: Focus['residues']): FocusResidue[] {
  return residues.map((residue) => {
    const { key, ...rest } = residue;
    void key;
    return rest;
  });
}

/** A molecule on its own, laid out flat as it would be drawn on paper (E13-S3, E13-S11). */
export function drawingOf(molecule: Molecule): FlatDrawing {
  const { atoms, bonds, place } = molecule;
  const pairs = bonds.map(({ a, b }) => [a, b] as const);
  const spots = layOut({
    atoms: atoms.map(({ unit, atom }) => unit.conformation.position(atom, Vec3())),
    bonds: pairs,
  });
  return {
    atoms: atoms.map(({ unit, atom }, i) => {
      const { charges, hydrogens } = chemistryOf(unit.model);
      const location = locationOf(place.atoms.structure, unit, atom);
      const symbol = String(Props.atom.type_symbol(location));
      return {
        name: Props.atom.auth_atom_id(location),
        element: symbol.slice(0, 1) + symbol.slice(1).toLowerCase(),
        charge: charges[atom]!,
        hydrogens: hydrogens[atom]!,
        at: spots[i]!,
      };
    }),
    bonds,
    rings: smallRings(atoms.length, pairs),
  };
}

/** The ligand in focus laid out flat, and what is around it. */
export function diagramOf(
  focus: Focus,
  molecule: Molecule,
  locate: Locate,
  distanceOf: (found: Found) => number | null,
): LigandDiagram {
  const { atoms, place } = molecule;
  const numbers = new Map(
    atoms.map(({ unit, atom }, i) => [`${unit.conformation.operator.name}/${atom}`, i]),
  );
  const residues = focus.residues;
  const links = focus.set.found.flatMap((found) => {
    if (focus.set.hidden.has(found.kind)) return [];
    const distance = distanceOf(found);
    const ends = found.ends.map((corner) =>
      corner.flatMap(({ object, copy, atom }) => {
        const number = object === place.object ? numbers.get(`${copy}/${atom}`) : undefined;
        return number === undefined ? [] : [number];
      }),
    );
    const own = ends[0]!.length > 0 ? 0 : 1;
    const [spot] = found.ends[1 - own]!;
    const at = spot && locate(spot);
    if (!at || !Unit.isAtomic(at.unit)) return [];
    const wanted = residueKey(spot.object, at.unit, at.element);
    const residue = residues.findIndex(({ key }) => key === wanted);
    if (distance === null || residue < 0 || ends[own]!.length === 0) return [];
    return [{ kind: found.kind, atoms: ends[own]!, residue, distance }];
  });
  return { ...drawingOf(molecule), residues: withoutKeys(residues), links };
}
