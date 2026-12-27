/** Spheres that solvent rolls over. Only typed arrays, so that a worker can take them. */
export interface AreaJob {
  /** x, y and z of each atom, one after the other. */
  readonly positions: Float32Array;
  /** In ångströms; 0 for atoms that aren't there, as hydrogens. */
  readonly radii: Float32Array;
  readonly probe: number;
}

/** On each atom. More would take longer and change the total by less than a hundredth. */
const POINTS = 200;

/**
 * The area on which the middle of a solvent molecule can be while it touches each atom, in Å²
 * (Shrake and Rupley, 1973): the part of points on a sphere around it that no other atom covers.
 */
export function computeAreas({ positions, radii, probe }: AreaJob): Float32Array<ArrayBuffer> {
  const count = radii.length;
  const areas = new Float32Array(count);
  const points = spiral(POINTS);
  let widest = 0;
  for (const radius of radii) widest = Math.max(widest, radius);
  if (widest === 0) return areas;

  const cells = new Map<number, number[]>();
  const width = 2 * (widest + probe);
  const cellAt = (value: number) => Math.floor(value / width) + 1000;
  const key = (x: number, y: number, z: number) => (x * 2048 + y) * 2048 + z;
  const cellOf = (atom: number) =>
    [0, 1, 2].map((axis) => cellAt(positions[atom * 3 + axis]!)) as [number, number, number];
  for (let atom = 0; atom < count; atom++) {
    if (radii[atom] === 0) continue;
    const cell = key(...cellOf(atom));
    const list = cells.get(cell);
    if (list) list.push(atom);
    else cells.set(cell, [atom]);
  }

  // For each neighbour, the way there and how far along it a point is covered.
  const near = new Float64Array(4 * 4096);
  for (let atom = 0; atom < count; atom++) {
    if (radii[atom] === 0) continue;
    const reach = radii[atom]! + probe;
    const [x, y, z] = [0, 1, 2].map((axis) => positions[atom * 3 + axis]!) as [
      number,
      number,
      number,
    ];
    const [cx, cy, cz] = cellOf(atom);
    let found = 0;
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (let k = cz - 1; k <= cz + 1; k++) {
          for (const other of cells.get(key(i, j, k)) ?? []) {
            if (other === atom || found >= 4096) continue;
            const [dx, dy, dz] = [
              positions[other * 3]! - x,
              positions[other * 3 + 1]! - y,
              positions[other * 3 + 2]! - z,
            ];
            const apart = dx * dx + dy * dy + dz * dz;
            const theirs = radii[other]! + probe;
            if (apart >= (reach + theirs) ** 2 || apart === 0) continue;
            near.set(
              [dx, dy, dz, (apart + reach * reach - theirs * theirs) / (2 * reach)],
              found * 4,
            );
            found++;
          }
        }
      }
    }
    let open = 0;
    // The one that covered a point often covers the next as well.
    let last = 0;
    for (let point = 0; point < POINTS; point++) {
      const [px, py, pz] = [points[point * 3]!, points[point * 3 + 1]!, points[point * 3 + 2]!];
      let covered = false;
      for (let step = 0; step < found && !covered; step++) {
        const at = ((last + step) % found) * 4;
        if (px * near[at]! + py * near[at + 1]! + pz * near[at + 2]! > near[at + 3]!) {
          covered = true;
          last = at / 4;
        }
      }
      if (!covered) open++;
    }
    areas[atom] = (open / POINTS) * 4 * Math.PI * reach * reach;
  }
  return areas;
}

/** Points spread evenly over a sphere of radius 1. */
function spiral(count: number): Float64Array {
  const points = new Float64Array(count * 3);
  const turn = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * i + 1) / count;
    const out = Math.sqrt(1 - y * y);
    points.set([Math.cos(turn * i) * out, y, Math.sin(turn * i) * out], i * 3);
  }
  return points;
}
