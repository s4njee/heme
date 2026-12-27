import type { TorsionClass } from '../engine/types';

type Vec = readonly [number, number, number];
/** A hydrogen on carbon is P: it can come nearer to oxygen, as in a weak hydrogen bond. */
type Element = 'H' | 'P' | 'C' | 'N' | 'O';

/** Every this many degrees there is a value in a map. */
export const STEP = 5;
/** Values along each side of a map. The last ones, at 180°, are the same as the first. */
export const SIZE = 360 / STEP + 1;

/**
 * How near atoms can come that aren't bonded, in ångströms: usually, and at the very least
 * (Ramachandran and Sasisekharan, 1968). By their elements in the order of the alphabet.
 */
const LIMITS: Readonly<Record<string, readonly [usual: number, least: number]>> = {
  HH: [2.0, 1.9],
  HO: [2.4, 2.2],
  HN: [2.4, 2.2],
  CH: [2.4, 2.2],
  OO: [2.7, 2.6],
  NO: [2.7, 2.6],
  CO: [2.8, 2.7],
  NN: [2.7, 2.6],
  CN: [2.9, 2.8],
  CC: [3.0, 2.9],
  HP: [2.0, 1.9],
  PP: [2.0, 1.9],
  OP: [2.2, 2.1],
  NP: [2.4, 2.2],
  CP: [2.4, 2.2],
};

const RADIANS = Math.PI / 180;
/** The angle at the alpha carbon gives way a little, and so does the plane of the peptide bond. */
const BENDS = [109, 112, 115];
const TWISTS = [-8, 0, 8];

const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: Vec): Vec => {
  const length = Math.hypot(...v);
  return [v[0] / length, v[1] / length, v[2] / length];
};

/** Where an atom is that is bonded to `c`, by the length, angle and dihedral of its bond. */
function after(a: Vec, b: Vec, c: Vec, length: number, angle: number, dihedral: number): Vec {
  const along = unit(minus(c, b));
  const normal = unit(cross(minus(b, a), along));
  const side = cross(normal, along);
  const [bend, turn] = [angle * RADIANS, dihedral * RADIANS];
  const parts = [
    -length * Math.cos(bend),
    length * Math.sin(bend) * Math.cos(turn),
    length * Math.sin(bend) * Math.sin(turn),
  ] as const;
  const at = (i: 0 | 1 | 2) =>
    c[i] + along[i] * parts[0] + side[i] * parts[1] + normal[i] * parts[2];
  return [at(0), at(1), at(2)];
}

interface Atom {
  readonly element: Element;
  readonly at: Vec;
}

/** Where the residue itself is. The bond of its nitrogen to the last residue turns with φ. */
interface Core {
  readonly n: Vec;
  readonly ca: Vec;
  readonly c: Vec;
  readonly side: readonly Atom[];
}

const atom = (element: Element, at: Vec): Atom => ({ element, at });

/** A residue with bonds as Engh and Huber (1991) have them. */
function coreOf(kind: TorsionClass, bend: number): Core {
  const n: Vec = [0, 0, 0];
  const ca: Vec = [1.458, 0, 0];
  const c: Vec = [1.458 - 1.525 * Math.cos(bend * RADIANS), 1.525 * Math.sin(bend * RADIANS), 0];
  const side = [
    atom('P', after(c, n, ca, 1.09, 108, 119)),
    // The left hand of L-amino acids. Glycine has two hydrogens.
    kind === 'glycine'
      ? atom('P', after(c, n, ca, 1.09, 108, -119))
      : atom('C', after(c, n, ca, 1.53, 110.5, -122.5)),
  ];
  return { n, ca, c, side };
}

/** The peptide bond before a residue: its CA, C, O and H. */
function beforeAt(kind: TorsionClass, { n, ca, c }: Core, phi: number) {
  const lastC = after(c, ca, n, 1.329, 121.7, phi);
  const lastO = after(ca, n, lastC, 1.231, 122.7, 0);
  return {
    ca: atom('C', after(ca, n, lastC, 1.525, 117.2, 180)),
    c: atom('C', lastC),
    o: atom('O', lastO),
    // The ring of a proline takes its place.
    h: kind === 'proline' ? null : atom('H', after(lastO, lastC, n, 1.01, 119, 180)),
  };
}

/** The peptide bond after it: O, N and CA, and H or the CD of a proline. */
function afterAt(kind: TorsionClass, { n, ca, c }: Core, psi: number, twist: number) {
  const nextN = after(n, ca, c, 1.329, 117.2, psi);
  return {
    o: atom('O', after(n, ca, c, 1.231, 120.1, psi + 180)),
    n: atom('N', nextN),
    ca: atom('C', after(ca, c, nextN, 1.458, 121.7, 180 + twist)),
    end:
      kind === 'pre_proline'
        ? atom('C', after(ca, c, nextN, 1.473, 125, twist))
        : atom('H', after(ca, c, nextN, 1.01, 119, twist)),
  };
}

type Room = readonly [usual: number, least: number];

/** How much room the tightest pair has, compared with its usual and its least distance. */
function roomOf(some: readonly Atom[], others: readonly Atom[]): Room {
  let [usual, least] = [Infinity, Infinity];
  for (const { element, at: a } of some) {
    for (const { element: other, at: b } of others) {
      const distance = Math.sqrt((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2);
      const limits = LIMITS[element <= other ? element + other : other + element]!;
      usual = Math.min(usual, distance - limits[0]);
      least = Math.min(least, distance - limits[1]);
    }
  }
  return [usual, least];
}

/** All angles of a map, one after the other. */
const ANGLES = Array.from({ length: SIZE }, (_, i) => i * STEP - 180);

/**
 * How much room there is at each φ and ψ, in the best of some slightly bent shapes. What is before
 * the residue turns with φ and what is after it with ψ, so each has to be placed only once.
 */
function compute(kind: TorsionClass): Regions {
  const usual = new Float32Array(SIZE * SIZE).fill(-Infinity);
  const least = new Float32Array(SIZE * SIZE).fill(-Infinity);
  for (const bend of BENDS) {
    const core = coreOf(kind, bend);
    const byPhi = ANGLES.map((phi) => {
      const { ca, c, o, h } = beforeAt(kind, core, phi);
      const room = roomOf([ca, o], [...core.side, atom('C', core.c)]);
      return { heavy: [ca, c, o], hydrogen: h ? [h] : [], room };
    });
    for (const twist of TWISTS) {
      const byPsi = ANGLES.map((psi) => {
        const next = afterAt(kind, core, psi, twist);
        // What comes near the nitrogen is no clash: in helices that is common.
        const room = roomOf([next.ca, next.end], core.side);
        const all = [next.o, next.n, next.ca, next.end];
        return { all, forHydrogen: next.end.element === 'H' ? all : all.slice(0, 3), room };
      });
      byPhi.forEach((before, i) =>
        byPsi.forEach((next, j) => {
          const rooms = [
            before.room,
            next.room,
            roomOf(before.heavy, next.all),
            roomOf(before.hydrogen, next.forHydrogen),
          ];
          const at = i * SIZE + j;
          usual[at] = Math.max(usual[at]!, Math.min(...rooms.map((room) => room[0])));
          least[at] = Math.max(least[at]!, Math.min(...rooms.map((room) => room[1])));
        }),
      );
    }
  }
  if (kind === 'proline') {
    ANGLES.forEach((phi, i) => {
      // Its ring holds φ near -65.
      const held = (25 - Math.abs(phi + 68)) / 40;
      for (let at = i * SIZE; at < (i + 1) * SIZE; at++) {
        usual[at] = Math.min(usual[at]!, held);
        least[at] = Math.min(least[at]!, held + 0.15);
      }
    });
  }
  return { usual, least };
}

export interface Regions {
  /** By φ and then ψ, from -180 to 180. Above 0 is inside. */
  readonly usual: Float32Array;
  readonly least: Float32Array;
}

const known = new Map<TorsionClass, Regions>();

/** Where the backbone can be without its atoms running into each other. */
export function regionsFor(kind: TorsionClass): Regions {
  const before = known.get(kind);
  if (before) return before;
  const regions = compute(kind);
  known.set(kind, regions);
  return regions;
}

/** Between the values around a place. */
function valueAt(map: Float32Array, phi: number, psi: number): number {
  const [x, y] = [(phi + 180) / STEP, (psi + 180) / STEP];
  const [i, j] = [Math.min(SIZE - 2, Math.floor(x)), Math.min(SIZE - 2, Math.floor(y))];
  const [u, v] = [x - i, y - j];
  const at = (a: number, b: number) => map[a * SIZE + b]!;
  return (
    at(i, j) * (1 - u) * (1 - v) +
    at(i + 1, j) * u * (1 - v) +
    at(i, j + 1) * (1 - u) * v +
    at(i + 1, j + 1) * u * v
  );
}

export type Region = 'allowed' | 'borderline' | 'outlier';

export function regionOf(kind: TorsionClass, phi: number, psi: number): Region {
  const { usual, least } = regionsFor(kind);
  if (valueAt(usual, phi, psi) > 0) return 'allowed';
  return valueAt(least, phi, psi) > 0 ? 'borderline' : 'outlier';
}
