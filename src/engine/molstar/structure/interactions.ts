import { Vec3 } from 'molstar/lib/mol-math/linear-algebra';
import {
  isAcetamidine,
  isCarboxylate,
  isGuanidine,
  isHalocarbon,
  isPhosphate,
  isQuaternaryAmine,
  isSulfate,
  isSulfonicAcid,
} from 'molstar/lib/mol-model-props/computed/chemistry/functional-group';
import {
  type ElementIndex,
  type Model,
  StructureElement,
  StructureProperties as Props,
  Unit,
} from 'molstar/lib/mol-model/structure';
import { isMetal } from 'molstar/lib/mol-model/structure/model/properties/atomic/types';
import type { RuntimeContext } from 'molstar/lib/mol-task';
import { CONTACT_KINDS, type ContactKind, type InteractionKind } from '../../types';
import { type Corner, neighbours, type Place, spotsIn } from './measurements';
import { FARTHEST_FROM_SULFUR, holdsMetal, isContact, isPolar, polarAtoms } from './polar';
import { isPolymerProtein } from './residues';
import { firstAlternates, valencesOf } from './valence';

/** Something that is found between two groups of atoms, each of them often a single one. */
export interface Found {
  readonly kind: InteractionKind;
  readonly ends: readonly [Corner, Corner];
}

/** Between the closest charged atoms, in ångströms (Barlow and Thornton, 1983). */
const SALT_BRIDGE = 4;
/** Between carbons. */
const HYDROPHOBIC = 4;
/** Closer than that, they are bonded, or a mistake in the model. */
const NOT_BONDED = 3;
const METAL = 3;
/** Between the middles of rings, and how far one may be off the other's axis. */
const STACKING = 5.5;
const CATION_PI = 6;
const OFF_AXIS = 2;
const HALOGEN = 4;
const DEGREE = Math.PI / 180;
const HALOGEN_ANGLE = 150 * DEGREE;
/** From lying flat on each other, or from standing at right angles. */
const STACKING_ANGLE = 30 * DEGREE;

type GroupKind =
  | 'positive'
  | 'negative'
  | 'ring'
  | 'carbon'
  | 'metal'
  /** Has electrons for a metal. */
  | 'holder'
  | 'halogen'
  | 'acceptor';

/** Atoms of one residue that act together. */
interface Group {
  readonly kind: GroupKind;
  readonly atoms: readonly number[];
  /** The carbon that holds a halogen. */
  readonly root?: number;
}

interface Chemistry {
  /** The groups that each atom is in. */
  readonly groups: ReadonlyMap<number, readonly Group[]>;
  /** Without all but the first of alternate locations, which can't touch each other. */
  readonly first: Uint8Array;
  /** Of each atom at pH 7, and how many hydrogens it has. */
  readonly charges: Int8Array;
  readonly hydrogens: Int8Array;
}

const known = new WeakMap<Model, Chemistry>();

/** Amino acids whose side chains are charged at pH 7. Histidine is so about one time in ten. */
const CHARGED: Readonly<Record<string, { kind: 'positive' | 'negative'; atoms: RegExp }>> = {
  ARG: { kind: 'positive', atoms: /^N(E|H1|H2)$/ },
  LYS: { kind: 'positive', atoms: /^NZ$/ },
  HIS: { kind: 'positive', atoms: /^N(D1|E2)$/ },
  ASP: { kind: 'negative', atoms: /^OD[12]$/ },
  GLU: { kind: 'negative', atoms: /^OE[12]$/ },
};

/** Has to be done with every model before `contactsBetween`. */
export async function prepareContacts(ctx: RuntimeContext, model: Model): Promise<void> {
  const { acceptors } = await polarAtoms(ctx, model);
  if (known.has(model)) return;
  const { structure, valences } = await valencesOf(ctx, model);
  const { atoms } = model.atomicHierarchy;
  const [charges, hydrogens] = [
    new Int8Array(atoms._rowCount),
    new Int8Array(atoms._rowCount),
  ] as const;
  const groups = new Map<number, Group[]>();
  const add = (kind: GroupKind, members: readonly number[], root?: number) => {
    if (members.length === 0) return;
    const group = { kind, atoms: members, ...(root === undefined ? {} : { root }) };
    for (const atom of members) {
      const list = groups.get(atom);
      if (list) list.push(group);
      else groups.set(atom, [group]);
    }
  };

  const location = StructureElement.Location.create(structure);
  for (const unit of structure.units) {
    const valence = valences.get(unit.id);
    if (!Unit.isAtomic(unit) || !valence) continue;
    const { elements, bonds, rings } = unit;
    const symbolAt = (i: number) =>
      String(atoms.type_symbol.value(elements[i]!) as string).toUpperCase();
    const nameAt = (i: number) => atoms.label_atom_id.value(elements[i]!);
    const bonded = (i: number) =>
      Array.from(
        { length: bonds.offset[i + 1]! - bonds.offset[i]! },
        (_, j) => bonds.b[bonds.offset[i]! + j]! as number,
      );
    location.unit = unit;
    for (let i = 0; i < elements.length; i++) {
      hydrogens[elements[i]!] = valence.totalH[i]!;
      // The rules are for organic molecules, and make nothing of iron.
      if (!isMetal(atoms.type_symbol.value(elements[i]!)))
        charges[elements[i]!] = valence.charge[i]!;
    }

    for (let from = 0, to = 0; from < elements.length; from = to) {
      const residue = unit.residueIndex[elements[from]!];
      while (to < elements.length && unit.residueIndex[elements[to]!] === residue) to++;
      const members = Array.from({ length: to - from }, (_, i) => from + i);
      const pick = (fits: (i: number) => boolean) =>
        members.filter(fits).map((i) => elements[i]! as number);
      location.element = elements[from]!;
      const protein = isPolymerProtein(location);
      const component = Props.atom.label_comp_id(location);

      for (const i of members) {
        const symbol = symbolAt(i);
        const index = i as StructureElement.UnitIndex;
        if (isMetal(atoms.type_symbol.value(elements[i]!))) add('metal', [elements[i]!]);
        else if (['N', 'O', 'S', 'SE'].includes(symbol)) {
          add('holder', [elements[i]!]);
          if (acceptors[elements[i]!]) add('acceptor', [elements[i]!]);
        } else if (['CL', 'BR', 'I'].includes(symbol)) {
          if (isHalocarbon(structure, unit, index)) {
            add('halogen', [elements[i]!], elements[bonded(i)[0]!]);
          } else if (bonded(i).length === 0) add('holder', [elements[i]!]);
        } else if (symbol === 'C') {
          if (bonded(i).every((j) => /^[CHD]$/.test(symbolAt(j)))) add('carbon', [elements[i]!]);
        }
      }

      const usual = protein ? CHARGED[component] : undefined;
      if (usual) {
        const charged = members.filter((i) => usual.atoms.test(nameAt(i)));
        // Free electrons that hold a metal can't take up a hydrogen as well.
        const taken = charged.some((i) =>
          holdsMetal(structure, unit, i as StructureElement.UnitIndex),
        );
        if (!(component === 'HIS' && taken)) {
          add(
            usual.kind,
            charged.map((i) => elements[i]!),
          );
        }
      }
      if (protein) {
        // The ends of the chain, unless they were just the last that could be seen.
        if (members.some((i) => nameAt(i) === 'OXT')) {
          add(
            'negative',
            pick((i) => /^O(XT)?$/.test(nameAt(i))),
          );
        }
        if (Props.residue.label_seq_id(location) === 1 && component !== 'ACE') {
          add(
            'positive',
            pick((i) => nameAt(i) === 'N'),
          );
        }
      } else if (Props.entity.type(location) !== 'water') {
        addCharges(members);
      }
    }
    for (const ring of rings.aromaticRings) {
      add(
        'ring',
        Array.from(rings.all[ring]!, (i) => elements[i]!),
      );
    }

    /** Of ligands and nucleotides, by their functional groups. */
    function addCharges(members: readonly number[]): void {
      const done = new Set<number>();
      const together = (kind: 'positive' | 'negative', among: readonly number[]) => {
        for (const i of among) done.add(i);
        add(
          kind,
          among.map((i) => elements[i]!),
        );
      };
      for (const i of members) {
        const args = [structure, unit as Unit.Atomic, i as StructureElement.UnitIndex] as const;
        const near = (symbol: string) => bonded(i).filter((j) => symbolAt(j) === symbol);
        if (isGuanidine(...args) || isAcetamidine(...args)) together('positive', near('N'));
        else if (isQuaternaryAmine(...args)) together('positive', [i]);
        else if (
          isPhosphate(...args) ||
          isSulfate(...args) ||
          isSulfonicAcid(...args) ||
          isCarboxylate(...args)
        ) {
          // The oxygens at the end, and not those that go on to something else.
          const ends = near('O').filter(
            (j) => bonded(j).filter((k) => !/^[HD]$/.test(symbolAt(k))).length === 1,
          );
          together('negative', ends);
        }
      }
      for (const i of members) {
        if (done.has(i) || isMetal(atoms.type_symbol.value(elements[i]!))) continue;
        const charge = valence!.charge[i]!;
        if (charge > 0 && symbolAt(i) === 'N') add('positive', [elements[i]!]);
        else if (charge < 0 && /^[NOS]$/.test(symbolAt(i))) add('negative', [elements[i]!]);
      }
    }
  }
  known.set(model, { groups, first: firstAlternates(model), charges, hydrogens });
}

/** What was found out by `prepareContacts`. */
export function chemistryOf(model: Model): Omit<Chemistry, 'groups'> {
  return known.get(model)!;
}

/** A group where a copy of the model puts it. */
interface Placed {
  readonly corner: Corner;
  readonly residue: string;
  /** The middle. */
  readonly at: Vec3;
  readonly points: readonly Vec3[];
  readonly root?: Vec3;
}

type Side = Record<GroupKind, Placed[]> & { readonly polar: ReturnType<typeof spotsIn> };

function sideOf(places: readonly Place[]): Side {
  const side: Side = {
    positive: [],
    negative: [],
    ring: [],
    carbon: [],
    metal: [],
    holder: [],
    halogen: [],
    acceptor: [],
    polar: [],
  };
  const spots = spotsIn(places).filter(({ unit, atom }) => known.get(unit.model)?.first[atom]);
  const seen = new Set<string>();
  for (const spot of spots) {
    const { object, copy, atom, unit } = spot;
    if (isPolar(spot)) side.polar.push(spot);
    const residue = `${object}/${copy}/${unit.residueIndex[atom as ElementIndex]}`;
    for (const group of known.get(unit.model)!.groups.get(atom) ?? []) {
      const key = `${object}/${copy}/${group.kind}/${group.atoms.join()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const place = (one: number) => unit.conformation.position(one as ElementIndex, Vec3());
      const points = group.atoms.map(place);
      const root = group.root === undefined ? {} : { root: place(group.root) };
      const corner = group.atoms.map((one) => ({ object, copy, atom: one }));
      side[group.kind].push({ corner, residue, points, at: middleOf(points), ...root });
    }
  }
  return side;
}

function middleOf(points: readonly Vec3[]): Vec3 {
  const sum = Vec3();
  for (const point of points) Vec3.add(sum, sum, point);
  return Vec3.scale(sum, sum, 1 / points.length);
}

const cornerKey = (corner: Corner) =>
  corner.map(({ object, copy, atom }) => `${object}/${copy}/${atom}`).join();
const inOrder = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * What the atoms of `from` do with those of `to`, going by where the heavy atoms are. The two can
 * overlap. Of what touches in many places, as greasy side chains do, only the closest counts.
 */
export function contactsBetween(
  from: readonly Place[],
  to: readonly Place[],
  kinds: readonly ContactKind[] = CONTACT_KINDS,
): Found[] {
  const [ours, theirs] = [sideOf(from), sideOf(to)];
  const found: (Found & { residues: string })[] = [];
  const wanted = new Set<ContactKind>(kinds);

  /** `measure` gives the distance of two groups that go together, and which atoms to draw it from. */
  const search = (
    kind: ContactKind,
    pairs: readonly (readonly [readonly Placed[], readonly Placed[]])[],
    reach: number,
    once: 'residues' | 'groups',
    measure: (a: Placed, b: Placed) => { distance: number; ends?: Found['ends'] } | null,
  ) => {
    const best = new Map<string, { distance: number; item: (typeof found)[number] }>();
    for (const [some, others] of pairs) {
      const near = neighbours(others, reach);
      for (const a of some) {
        for (const b of near(a.at)) {
          if (a.residue === b.residue) continue;
          const measured = measure(a, b);
          if (!measured) continue;
          const residues = inOrder(a.residue, b.residue);
          const key =
            once === 'residues' ? residues : inOrder(cornerKey(a.corner), cornerKey(b.corner));
          const { distance, ends = [a.corner, b.corner] } = measured;
          if ((best.get(key)?.distance ?? Infinity) <= distance) continue;
          best.set(key, { distance, item: { kind, ends, residues } });
        }
      }
    }
    for (const { item } of best.values()) found.push(item);
  };
  const both = (one: GroupKind, other: GroupKind) =>
    [
      [ours[one], theirs[other]],
      [ours[other], theirs[one]],
    ] as const;

  // Found even when only hydrogen bonds are wanted, which aren't counted where these are.
  const inBridges = new Set<string>();
  search('salt_bridge', both('positive', 'negative'), 8, 'groups', (a, b) => {
    const closest = closestOf(a, b);
    if (closest.distance > SALT_BRIDGE) return null;
    for (const p of a.corner) {
      for (const q of b.corner) inBridges.add(inOrder(cornerKey([p]), cornerKey([q])));
    }
    return closest;
  });

  if (wanted.has('hbond')) {
    const near = neighbours(theirs.polar, FARTHEST_FROM_SULFUR);
    const seen = new Set<string>();
    for (const a of ours.polar) {
      for (const b of near(a.at)) {
        if (!isContact(a, b, Vec3.distance(a.at, b.at))) continue;
        const ends = [[bare(a)], [bare(b)]] as const;
        const key = inOrder(cornerKey(ends[0]), cornerKey(ends[1]));
        if (seen.has(key) || (wanted.has('salt_bridge') && inBridges.has(key))) continue;
        seen.add(key);
        found.push({ kind: 'hbond', ends, residues: '' });
      }
    }
  }
  search('pi_stacking', [[ours.ring, theirs.ring]], STACKING, 'residues', (a, b) => {
    const distance = Vec3.distance(a.at, b.at);
    const [one, other] = [normalOf(a), normalOf(b)];
    const angle = Math.acos(Math.min(1, Math.abs(Vec3.dot(one, other))));
    const flat = angle <= STACKING_ANGLE;
    const upright = angle >= Math.PI / 2 - STACKING_ANGLE;
    const off = Math.min(offAxis(a, one, b), offAxis(b, other, a));
    return distance <= STACKING && (flat || upright) && off <= OFF_AXIS ? { distance } : null;
  });
  search('cation_pi', both('positive', 'ring'), CATION_PI, 'residues', (a, b) => {
    const distance = Vec3.distance(a.at, b.at);
    const [ring, cation] = ours.ring.includes(a) || theirs.ring.includes(a) ? [a, b] : [b, a];
    const off = offAxis(ring, normalOf(ring), cation);
    return distance <= CATION_PI && off <= OFF_AXIS ? { distance } : null;
  });
  if (wanted.has('hydrophobic')) {
    search('hydrophobic', [[ours.carbon, theirs.carbon]], HYDROPHOBIC, 'residues', (a, b) => {
      const distance = Vec3.distance(a.at, b.at);
      return distance >= NOT_BONDED && distance <= HYDROPHOBIC ? { distance } : null;
    });
  }
  search('metal', both('metal', 'holder'), METAL, 'groups', (a, b) => {
    const distance = Vec3.distance(a.at, b.at);
    return distance <= METAL ? { distance } : null;
  });
  search('halogen', both('halogen', 'acceptor'), HALOGEN, 'groups', (a, b) => {
    const [halogen, acceptor] = a.root ? [a, b] : [b, a];
    const distance = Vec3.distance(a.at, b.at);
    return distance <= HALOGEN && pointsAt(halogen, acceptor) ? { distance } : null;
  });
  // Rings that lie on each other touch with all their carbons, which says nothing more.
  const stacked = new Set(
    found.flatMap(({ kind, residues }) => (kind === 'pi_stacking' ? [residues] : [])),
  );
  return found
    .filter(({ kind }) => wanted.has(kind as ContactKind))
    .filter(
      ({ kind, residues }) =>
        !(kind === 'hydrophobic' && wanted.has('pi_stacking') && stacked.has(residues)),
    )
    .map(({ kind, ends }) => ({ kind, ends }))
    .sort((a, b) => kinds.indexOf(a.kind as ContactKind) - kinds.indexOf(b.kind as ContactKind));
}

type Spotted = ReturnType<typeof spotsIn>[number];
const bare = ({ object, copy, atom }: Spotted) => ({ object, copy, atom });

function closestOf(a: Placed, b: Placed): { distance: number; ends: Found['ends'] } {
  let closest = { distance: Infinity, ends: [a.corner, b.corner] as Found['ends'] };
  a.points.forEach((p, i) =>
    b.points.forEach((q, j) => {
      const distance = Vec3.distance(p, q);
      if (distance < closest.distance) {
        closest = { distance, ends: [[a.corner[i]!], [b.corner[j]!]] };
      }
    }),
  );
  return closest;
}

/** At right angles to a ring. */
function normalOf({ at, points }: Placed): Vec3 {
  const sum = Vec3();
  points.forEach((point, i) => {
    const next = points[(i + 1) % points.length]!;
    const [p, q] = [Vec3.sub(Vec3(), point, at), Vec3.sub(Vec3(), next, at)];
    Vec3.add(sum, sum, Vec3.cross(Vec3(), p, q));
  });
  return Vec3.normalize(sum, sum);
}

/** How far the middle of `other` is from the line through a ring's middle at right angles to it. */
function offAxis({ at }: Placed, normal: Vec3, other: Placed): number {
  const between = Vec3.sub(Vec3(), other.at, at);
  return Vec3.magnitude(Vec3.scaleAndSub(between, between, normal, Vec3.dot(between, normal)));
}

/** Whether an atom is where the bond of a halogen points, which is where that lacks electrons. */
function pointsAt({ at, root }: Placed, other: Placed): boolean {
  const [back, ahead] = [Vec3.sub(Vec3(), root!, at), Vec3.sub(Vec3(), other.at, at)];
  return Vec3.angle(back, ahead) >= HALOGEN_ANGLE;
}
