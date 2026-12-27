import { type ElementIndex, type Model, type ResidueIndex } from 'molstar/lib/mol-model/structure';

/** Alpha carbons this close, in ångströms, belong to residues that touch. */
const CONTACT = 8;
/** Neighbours along the chain always touch, which says nothing. */
const APART = 4;
/** Residues. Smaller pieces are part of something larger. */
const SMALLEST = 40;
/** Contacts across a cut, relative to the size of its face, below which there are two domains. */
const LOOSE = 0.9;
/** Longer chains are looked at in steps of several residues. */
const FINEST_STEPS = 1200;

const known = new WeakMap<Model, Int32Array>();

/**
 * Which domain each residue is in: a number from 0, or -1 outside of proteins.
 *
 * Files don't say, so this estimates it from the shape alone, much as the PDP method does
 * (Alexandrov & Shindyalov 2003): cut a chain in two wherever few residues touch across the cut,
 * and go on with the pieces. A piece can be a stretch from the middle, with both ends in the other.
 */
export function domainsOf(model: Model): Int32Array {
  const before = known.get(model);
  if (before) return before;
  const { atoms, atomSourceIndex, residueAtomSegments, chainAtomSegments } = model.atomicHierarchy;
  const domains = new Int32Array(residueAtomSegments.count).fill(-1);
  let next = 0;
  // Mol* sorts chains by entity; the file's own order is what people expect.
  const { offsets, count } = chainAtomSegments;
  const inFile = (chain: number) => atomSourceIndex.value(offsets[chain]!);
  const chains = Array.from({ length: count }, (_, chain) => chain);
  for (const chain of chains.sort((a, b) => inFile(a) - inFile(b))) {
    const residues: ResidueIndex[] = [];
    const alphas: ElementIndex[] = [];
    let last = -1;
    const [first, end] = [offsets[chain]!, offsets[chain + 1]!];
    for (let atom = first; atom < end; atom++) {
      const residue = residueAtomSegments.index[atom]!;
      if (residue === last || atoms.label_atom_id.value(atom) !== 'CA') continue;
      if (String(atoms.type_symbol.value(atom)) !== 'C') continue;
      last = residue;
      residues.push(residue);
      alphas.push(atom);
    }
    // Some ligands have one atom of that name.
    if (residues.length < 2) continue;
    for (const domain of split(positions(model, alphas))) {
      for (const i of domain) domains[residues[i]!] = next;
      next++;
    }
  }
  known.set(model, domains);
  return domains;
}

type Points = readonly (readonly [number, number, number])[];

function positions(model: Model, atoms: readonly ElementIndex[]): Points {
  const { x, y, z } = model.atomicConformation;
  return atoms.map((atom) => [x[atom]!, y[atom]!, z[atom]!]);
}

/** Divide a chain, given by its alpha carbons, into domains. Each is a list of indices. */
export function split(points: Points): number[][] {
  const contacts = contactsOf(points);
  const whole = Array.from(points, (_, i) => i);
  const done: number[][] = [];
  const queue = [whole];
  for (let piece = queue.pop(); piece; piece = queue.pop()) {
    const cut = looseCut(piece, contacts);
    if (cut) queue.push(...cut);
    else done.push(piece);
  }
  return done.sort((a, b) => a[0]! - b[0]!);
}

function contactsOf(points: Points): number[][] {
  const cells = new Map<string, number[]>();
  const cellOf = (value: number) => Math.floor(value / CONTACT);
  const contacts: number[][] = points.map(() => []);
  points.forEach(([x, y, z], i) => {
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const key = `${cellOf(x) + dx},${cellOf(y) + dy},${cellOf(z) + dz}`;
          for (const j of cells.get(key) ?? []) {
            const other = points[j]!;
            if (i - j < APART) continue;
            if (Math.hypot(x - other[0], y - other[1], z - other[2]) > CONTACT) continue;
            contacts[i]!.push(j);
            contacts[j]!.push(i);
          }
        }
      }
    }
    const key = `${cellOf(x)},${cellOf(y)},${cellOf(z)}`;
    const cell = cells.get(key);
    if (cell) cell.push(i);
    else cells.set(key, [i]);
  });
  return contacts;
}

/** The best way to cut `piece` in two, if the halves are only loosely connected. */
function looseCut(piece: readonly number[], contacts: number[][]): [number[], number[]] | null {
  const n = piece.length;
  if (n < 2 * SMALLEST) return null;
  const step = Math.ceil(n / FINEST_STEPS);
  const steps = Math.ceil(n / step);
  const place = new Map(piece.map((residue, i) => [residue, Math.floor(i / step)]));

  // sums[a][b] counts contacts between the first a steps and the first b.
  const width = steps + 1;
  const sums = new Int32Array(width * width);
  piece.forEach((residue, i) => {
    const row = Math.floor(i / step) + 1;
    for (const other of contacts[residue]!) {
      const column = place.get(other);
      if (column !== undefined) sums[row * width + column + 1]!++;
    }
  });
  for (let a = 1; a < width; a++) {
    for (let b = 1; b < width; b++) {
      sums[a * width + b]! +=
        sums[(a - 1) * width + b]! + sums[a * width + b - 1]! - sums[(a - 1) * width + b - 1]!;
    }
  }
  const within = (a: number, b: number) =>
    sums[b * width + b]! - 2 * sums[a * width + b]! + sums[a * width + a]!;
  const touching = (a: number, b: number) => sums[b * width + steps]! - sums[a * width + steps]!;

  let best = { score: LOOSE, from: 0, to: 0 };
  for (let from = 0; from < steps; from++) {
    for (let to = from + 1; to <= steps; to++) {
      const inside = Math.min(to * step, n) - from * step;
      const outside = n - inside;
      if (inside < SMALLEST || outside < SMALLEST) continue;
      const across = touching(from, to) - within(from, to);
      const score = across / Math.min(inside, outside) ** (2 / 3);
      if (score < best.score) best = { score, from, to };
    }
  }
  if (best.to === 0) return null;
  const [from, to] = [best.from * step, best.to * step];
  return [piece.slice(from, to), [...piece.slice(0, from), ...piece.slice(to)]];
}
