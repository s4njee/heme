import { type Mat4, Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import { MinimizeRmsd } from 'molstar/lib/mol-math/linear-algebra/3d/minimize-rmsd';
import { TMAlign } from 'molstar/lib/mol-math/linear-algebra/3d/tm-align';
import {
  type StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { align } from 'molstar/lib/mol-model/sequence/alignment/alignment';
import { EngineError, type Superposition } from '../../types';
import { Atoms } from './atoms';
import { locationOf, type ResidueAtoms, residuesIn } from './residue-list';
import { isPolymerNucleic, isPolymerProtein, letterOf } from './residues';

type Location = StructureElement.Location;
export type Point = readonly [x: number, y: number, z: number];
/** Where an atom of the mobile structure is, and the one it should end up on. */
export type Pair = readonly [mobile: Point, target: Point];

export interface Fit {
  /** Moves the mobile atoms onto the target. */
  readonly matrix: Mat4;
  readonly result: Superposition;
}

/** Two residues that take the same place. */
export interface Matched {
  readonly mobile: ResidueAtoms;
  readonly target: ResidueAtoms;
  readonly identical: boolean;
}

export interface Alignment extends Fit {
  readonly matched: readonly Matched[];
}

interface Residue {
  readonly letter: string;
  readonly isNucleic: boolean;
  readonly of: ResidueAtoms;
  readonly atoms: ReadonlyMap<string, Point>;
}

/** Aligning takes time and memory in proportion to the product of the two lengths. */
const MOST_COMPARISONS = 25_000_000;
/** A rotation needs three points. */
const FEWEST = 3;

/** The residues of proteins and nucleic acids among `atoms`, chain by chain. */
function polymerIn(atoms: Atoms): Residue[] {
  return residuesIn([{ object: 0, name: '', atoms }]).flatMap((of) => {
    const { structure, unit } = of;
    const first = locationOf(structure, unit, of.atoms[0]!);
    const isNucleic = isPolymerNucleic(first);
    if (!isNucleic && !isPolymerProtein(first)) return [];
    const names = new Map<string, Point>();
    for (const atom of of.atoms) {
      const location = locationOf(structure, unit, atom);
      const name = Props.atom.label_atom_id(location);
      // Of alternate locations, the first.
      if (!names.has(name)) names.set(name, pointAt(location));
    }
    const letter = letterOf(Props.atom.label_comp_id(first));
    return [{ letter, isNucleic, of, atoms: names }];
  });
}

const pointAt = (location: Location): Point => [
  Props.atom.x(location),
  Props.atom.y(location),
  Props.atom.z(location),
];

/**
 * As PyMOL's `align`: pair the residues by their sequence and their atoms by name, then fit, leave
 * out the pairs that lie much farther apart than the others, and fit again.
 */
export function fitBySequence(
  mobile: Atoms,
  target: Atoms,
  { cutoff, cycles }: { cutoff: number; cycles: number },
): Alignment {
  const [ours, theirs] = [polymerIn(mobile), polymerIn(target)];
  checkLengths(ours.length, theirs.length);
  const letters = (residues: readonly Residue[]) => residues.map(({ letter }) => letter);
  // Amino acids that replace each other often count as similar, or relatives would be paired up
  // wrongly wherever few residues are the same. Bases are either the same or not.
  const isNucleic = [...ours, ...theirs].every((residue) => residue.isNucleic);
  const { aliA, aliB } = align(letters(ours), letters(theirs), {
    substMatrix: isNucleic ? 'default' : 'blosum62',
  });
  const pairs: Pair[] = [];
  const matched: Matched[] = [];
  let [a, b] = [0, 0];
  for (let i = 0; i < aliA.length; i++) {
    const [one, other] = [
      aliA[i] === '-' ? null : ours[a++]!,
      aliB[i] === '-' ? null : theirs[b++]!,
    ];
    if (!one || !other) continue;
    matched.push(match(one, other));
    for (const [name, point] of one.atoms) {
      const partner = other.atoms.get(name);
      if (partner) pairs.push([point, partner]);
    }
  }
  return { ...fitWithoutOutliers(pairs, cutoff, cycles), matched };
}

const match = (mobile: Residue, target: Residue): Matched => ({
  mobile: mobile.of,
  target: target.of,
  identical: mobile.letter === target.letter && mobile.letter !== 'X',
});

function fitWithoutOutliers(all: readonly Pair[], cutoff: number, cycles: number): Fit {
  let pairs = all;
  let fit = superpose(pairs);
  for (let cycle = 0; cycle < cycles; cycle++) {
    if (fit.rmsd < 1e-3) break;
    const { bTransform } = fit;
    const near = pairs.filter(([mobile, target]) => {
      const moved = Vec3.transformMat4(Vec3(), Vec3.create(...mobile), bTransform);
      return Vec3.distance(moved, Vec3.create(...target)) <= cutoff * fit.rmsd;
    });
    if (near.length === pairs.length || near.length < FEWEST) break;
    pairs = near;
    fit = superpose(pairs);
  }
  return {
    matrix: fit.bTransform,
    result: { rmsd: fit.rmsd, atoms: pairs.length, rejected: all.length - pairs.length },
  };
}

export function superpose(pairs: readonly Pair[]): { bTransform: Mat4; rmsd: number } {
  if (pairs.length < FEWEST) {
    throw new EngineError(
      'cannot-align',
      `Only ${pairs.length} atoms of the two match, which is too few to fit one on the other.`,
    );
  }
  const [mobile, target] = [0, 1].map((side) => tableOf(pairs.map((pair) => pair[side]!)));
  const { bTransform } = MinimizeRmsd.compute({ a: target!, b: mobile! });
  // Measured, since the one that comes with the fit is off by about 0.01 Å where atoms coincide.
  const squares = pairs.reduce((sum, [from, to]) => {
    const at = Vec3.transformMat4(Vec3(), Vec3.create(...from), bTransform);
    return sum + Vec3.squaredDistance(at, Vec3.create(...to));
  }, 0);
  return { bTransform, rmsd: Math.sqrt(squares / pairs.length) };
}

function tableOf(points: readonly Point[]): MinimizeRmsd.Positions {
  const table = MinimizeRmsd.Positions.empty(points.length);
  points.forEach(([x, y, z], i) => {
    table.x[i] = x;
    table.y[i] = y;
    table.z[i] = z;
  });
  return table;
}

/** By the shape of the backbone alone, with TM-align, for proteins with unlike sequences. */
export function fitByStructure(mobile: Atoms, target: Atoms): Alignment {
  const [ours, theirs] = [mobile, target].map((atoms) =>
    polymerIn(atoms).filter((residue) => residue.atoms.has('CA')),
  ) as [Residue[], Residue[]];
  checkLengths(ours.length, theirs.length);
  const trace = (residues: readonly Residue[]) =>
    tableOf(residues.map(({ atoms }) => atoms.get('CA')!));
  const found = TMAlign.compute({ a: trace(theirs), b: trace(ours) });
  const { alignmentA, alignmentB } = found;
  return {
    matrix: found.bTransform,
    result: {
      rmsd: found.rmsd,
      atoms: found.alignedLength,
      rejected: 0,
      // A chain that fits on one of four has the same fold, however long the others make it.
      score: Math.max(found.tmScoreA, found.tmScoreB),
    },
    matched: Array.from(alignmentB, (place, i) => match(ours[place]!, theirs[alignmentA[i]!]!)),
  };
}

/** The first atom of each selection on the first of the other, and so on. */
export function fitInOrder(selections: readonly (readonly [Atoms, Atoms])[]): Fit {
  const pairs = selections.flatMap(([mobile, target], i): Pair[] => {
    const [ours, theirs] = [pointsIn(mobile), pointsIn(target)];
    if (ours.length !== theirs.length) {
      throw new EngineError(
        'cannot-align',
        `${selections.length > 1 ? `In pair ${i + 1}, the` : 'The'} selections have ${ours.length} and ${theirs.length} atoms. They need as many as each other.`,
      );
    }
    return ours.map((point, at) => [point, theirs[at]!]);
  });
  const { bTransform: matrix, rmsd } = superpose(pairs);
  return { matrix, result: { rmsd, atoms: pairs.length, rejected: 0 } };
}

/** In the order of the file. */
function pointsIn(atoms: Atoms): Point[] {
  const found: { at: Point; place: number }[] = [];
  Atoms.forEachLocation(atoms, (location) => {
    if (!Unit.isAtomic(location.unit)) return;
    found.push({ at: pointAt(location), place: Props.atom.sourceIndex(location) });
  });
  return found.sort((a, b) => a.place - b.place).map(({ at }) => at);
}

function checkLengths(mobile: number, target: number): void {
  if (mobile < FEWEST || target < FEWEST) {
    throw new EngineError(
      'cannot-align',
      `The ${mobile < FEWEST ? 'first' : 'second'} selection has too few residues of protein or nucleic acid to align.`,
    );
  }
  if (mobile * target > MOST_COMPARISONS) {
    throw new EngineError(
      'cannot-align',
      `That is too much to align at once: ${mobile} and ${target} residues. Select one chain of each.`,
    );
  }
}

/** Compare the atoms that both have, going by their chain, residue number and name. */
export function compareAtoms(mobile: Atoms, target: Atoms, fit: boolean): Superposition {
  const [ours, theirs] = [namedIn(mobile), namedIn(target)];
  // Chains that are to be compared often have different names.
  const single = ours.chains.size === 1 && theirs.chains.size === 1;
  const keyed = ({ points }: Named) =>
    new Map(points.map(({ chain, key, point }) => [single ? key : `${chain}/${key}`, point]));
  const partners = keyed(theirs);
  const pairs = [...keyed(ours)].flatMap(([key, point]): Pair[] => {
    const partner = partners.get(key);
    return partner ? [[point, partner]] : [];
  });
  if (pairs.length === 0) {
    throw new EngineError(
      'cannot-align',
      'The two have no atoms with the same chain, residue number and name. To pair them by sequence, use align.',
    );
  }
  if (fit) return { rmsd: superpose(pairs).rmsd, atoms: pairs.length, rejected: 0 };
  const squares = pairs.map(
    ([a, b]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2,
  );
  const rmsd = Math.sqrt(squares.reduce((sum, one) => sum + one, 0) / pairs.length);
  return { rmsd, atoms: pairs.length, rejected: 0 };
}

interface Named {
  readonly chains: ReadonlySet<string>;
  readonly points: readonly { chain: string; key: string; point: Point }[];
}

function namedIn(atoms: Atoms): Named {
  const chains = new Set<string>();
  const points: { chain: string; key: string; point: Point }[] = [];
  const seen = new Set<string>();
  Atoms.forEachLocation(atoms, (location) => {
    if (!Unit.isAtomic(location.unit)) return;
    const chain = Props.chain.auth_asym_id(location);
    const number = `${Props.residue.auth_seq_id(location)}${Props.residue.pdbx_PDB_ins_code(location)}`;
    const key = `${number}/${Props.atom.auth_atom_id(location)}`;
    // Of alternate locations and the copies of an assembly, the first.
    if (seen.has(`${chain}/${key}`)) return;
    seen.add(`${chain}/${key}`);
    chains.add(chain);
    points.push({ chain, key, point: pointAt(location) });
  });
  return { chains, points };
}
