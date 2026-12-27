import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import type { Structure, Unit } from 'molstar/lib/mol-model/structure';
import type { BackboneKind, TorsionClass } from '../../types';
import { Atoms } from './atoms';
import type { Found } from './interactions';
import { neighbours, type Place } from './measurements';

/** The backbone of one residue of a protein, where it is. */
export interface Peptide {
  readonly object: number;
  readonly copy: string;
  readonly unit: Unit.Atomic;
  /** Its place in the model, and in the sequence. */
  readonly residue: number;
  readonly place: number;
  readonly name: string;
  /** Null for what wasn't seen. */
  readonly n: Point | null;
  readonly ca: Point | null;
  readonly c: Point | null;
  readonly o: Point | null;
  before: Peptide | null;
  after: Peptide | null;
}

interface Point {
  readonly atom: number;
  readonly at: Vec3;
}

/** Ångströms from the carbon of one residue to the nitrogen of the next, if they are bonded. */
const PEPTIDE_BOND = 2;

/** The residues of a selection that have any part of a backbone, linked to their neighbours. */
export function peptidesIn(places: readonly Place[]): Peptide[] {
  return places.flatMap(({ object, atoms }) => {
    const chosen = new Set<string>();
    Atoms.forEachLocation(atoms, ({ unit, element }) => {
      if ('residueIndex' in unit) chosen.add(`${unit.id}/${unit.residueIndex[element]}`);
    });
    // The neighbours count as well where they are not selected.
    return peptidesOf(atoms.structure, object).filter(({ unit, residue }) =>
      chosen.has(`${unit.id}/${residue}`),
    );
  });
}

function peptidesOf(structure: Structure, object: number): Peptide[] {
  const { atoms, residues } = structure.models[0]!.atomicHierarchy;
  const all: Peptide[] = [];
  for (const unit of structure.units) {
    if (!('residueIndex' in unit)) continue;
    const { elements, residueIndex, conformation } = unit;
    let last: Peptide | null = null;
    for (let from = 0, to = 0; from < elements.length; from = to) {
      const residue = residueIndex[elements[from]!]!;
      const points = new Map<string, Point>();
      for (; to < elements.length && residueIndex[elements[to]!] === residue; to++) {
        const atom = elements[to]!;
        const name = atoms.label_atom_id.value(atom);
        // Of alternate locations, the first one.
        if (!/^(N|CA|C|O)$/.test(name) || points.has(name)) continue;
        points.set(name, { atom, at: conformation.position(atom, Vec3()) });
      }
      const get = (name: string) => points.get(name) ?? null;
      const [n, ca, c, o] = [get('N'), get('CA'), get('C'), get('O')];
      // Calcium is called CA as well.
      if (!ca || !(n || c)) {
        last = null;
        continue;
      }
      const peptide: Peptide = {
        object,
        copy: conformation.operator.name,
        unit: unit as Unit.Atomic,
        residue,
        place: residues.label_seq_id.value(residue),
        name: atoms.label_comp_id.value(elements[from]!),
        n,
        ca,
        c,
        o,
        before: null,
        after: null,
      };
      if (last?.c && n && Vec3.distance(last.c.at, n.at) < PEPTIDE_BOND) {
        peptide.before = last;
        last.after = peptide;
      }
      all.push(peptide);
      last = peptide;
    }
  }
  return all;
}

export interface Torsion {
  readonly peptide: Peptide;
  readonly phi: number;
  readonly psi: number;
  readonly class: TorsionClass;
}

/** φ and ψ of the residues that have both. */
export function torsionsOf(peptides: readonly Peptide[]): Torsion[] {
  const degrees = 180 / Math.PI;
  return peptides.flatMap((peptide) => {
    const { n, ca, c, before, after } = peptide;
    if (!n || !ca || !c || !before?.c || !after?.n) return [];
    const phi = Vec3.dihedralAngle(before.c.at, n.at, ca.at, c.at) * degrees;
    const psi = Vec3.dihedralAngle(n.at, ca.at, c.at, after.n.at) * degrees;
    return [{ peptide, phi, psi, class: classOf(peptide) }];
  });
}

/** Glycine has no side chain in the way. That of proline holds φ, and pushes the one before. */
function classOf({ name, after }: Peptide): TorsionClass {
  if (name === 'GLY') return 'glycine';
  if (name === 'PRO') return 'proline';
  return after?.name === 'PRO' ? 'pre_proline' : 'general';
}

/** kcal/mol, by Kabsch and Sander (1983), as in DSSP. */
const WEAKEST = -0.5;
const COUPLING = 27.9;
/** Between alpha carbons. No two residues can bond from farther away. */
const REACH = 9;

/**
 * The hydrogen bond of each N–H with a C=O of the backbone, if it has one. Where it could go to two
 * of them, as in tight turns of helices, only the stronger counts.
 */
export function backboneBonds(peptides: readonly Peptide[]): Found[] {
  const accepting = peptides.flatMap((peptide) => {
    const { ca, c, o } = peptide;
    return c && o ? [{ peptide, c, o, at: ca!.at }] : [];
  });
  const near = neighbours(accepting, REACH);
  return peptides.flatMap((donor) => {
    const { n, ca, before, name } = donor;
    if (!n || !before?.c || !before.o || name === 'PRO') return [];
    // On the other side of the peptide bond from the oxygen.
    const back = Vec3.sub(Vec3(), before.c.at, before.o.at);
    const hydrogen = Vec3.scaleAndAdd(Vec3(), n.at, Vec3.normalize(back, back), 1);
    let best: { energy: number; to: (typeof accepting)[number] } | null = null;
    for (const to of near(ca!.at)) {
      if (to.peptide === donor || to.peptide === before) continue;
      const energy =
        COUPLING *
        (1 / Vec3.distance(to.o.at, n.at) +
          1 / Vec3.distance(to.c.at, hydrogen) -
          1 / Vec3.distance(to.o.at, hydrogen) -
          1 / Vec3.distance(to.c.at, n.at));
      if (energy < (best?.energy ?? WEAKEST)) best = { energy, to };
    }
    if (!best) return [];
    const { peptide, o } = best.to;
    const spot = (one: Peptide, atom: number) => [{ object: one.object, copy: one.copy, atom }];
    const kind = kindOf(donor, peptide);
    return [{ kind, ends: [spot(donor, n.atom), spot(peptide, o.atom)] as const }];
  });
}

function kindOf(donor: Peptide, acceptor: Peptide): BackboneKind {
  if (donor.unit !== acceptor.unit) return 'ladder_bond';
  const steps: Partial<Record<number, BackboneKind>> = {
    3: 'turn_bond',
    4: 'helix_bond',
    5: 'pi_bond',
  };
  return steps[donor.place - acceptor.place] ?? 'ladder_bond';
}
