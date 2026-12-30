import { Column, Table } from 'molstar/lib/mol-data/db';
import { createModels } from 'molstar/lib/mol-model-formats/structure/basic/parser';
import { BasicSchema, createBasic } from 'molstar/lib/mol-model-formats/structure/basic/schema';
import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif';
import { type ElementIndex, Model } from 'molstar/lib/mol-model/structure';
import type { RuntimeContext } from 'molstar/lib/mol-task';
import type { Matches } from './carry-over';
import type { Link } from './links';
import type { Guest, Path } from './morph';
import { rowOf } from './mutation';
import { predictLike } from './residues';

/** A path whose atoms include those that come on the way. */
export interface Visited {
  readonly model: Model;
  readonly path: Path & Visits;
  readonly links: readonly Link[];
  /** For each atom of the new model, the same one in the old, or -1 for a guest's. */
  readonly matches: Matches;
  /** The same, but a guest's atoms point at the one that holds it. */
  readonly parents: Matches;
}

export interface Visits {
  /** 1 for the atoms of guests, which come on the way. */
  readonly arriving: Uint8Array;
}

/** What a path is without guests, or where Heme can't add atoms to a model. */
export function visitedByNone(model: Model, path: Path, links: readonly Link[]): Visited {
  const total = model.atomicHierarchy.atoms._rowCount;
  const matches = Int32Array.from({ length: total }, (_, atom) => atom);
  const arriving = new Uint8Array(total);
  return { model, path: { ...path, arriving }, links, matches, parents: matches };
}

/** Put the guests of a path into the model that it leads along. */
export async function visit(
  ctx: RuntimeContext,
  model: Model,
  path: Path,
  links: readonly Link[],
): Promise<Visited> {
  const { guests } = path;
  const none = visitedByNone(model, path, links);
  if (guests.length === 0 || !MmcifFormat.is(model.sourceData)) return none;
  const total = model.atomicHierarchy.atoms._rowCount;
  const basic = createBasic(model.sourceData.data.db, true);
  const { atom_site: old } = basic;
  const names = model.atomicHierarchy.atoms.label_atom_id;
  const rows = Array.from({ length: total }, (_, atom) => rowOf(model, atom));
  // A model with other atoms than its file can't be read from there again.
  if (rows.some((row, atom) => old.label_atom_id.value(row) !== names.value(atom))) return none;

  const added = guests.flatMap((guest, index) =>
    guest.atoms.map((atom) => ({ guest, index, atom })),
  );
  const order = rows.map((_, atom) => atom).sort((a, b) => rows[a]! - rows[b]!);
  const from = [...order, ...added.map(({ guest }) => guest.anchor)];
  const view = Table.view(
    old,
    old._schema,
    from.map((atom) => rows[atom]!),
  );
  const guestAt = (row: number) => added[row - total];
  type Added = (typeof added)[number];
  const texts = (column: Column<string>, value: (one: Added) => string) =>
    Column.ofStringArray(
      from.map((_, row) => (guestAt(row) ? value(guestAt(row)!) : column.value(row))),
    );
  const numbers = (column: Column<number>, value: (one: Added) => number, whole = false) => {
    const all = from.map((_, row) => (guestAt(row) ? value(guestAt(row)!) : column.value(row)));
    return whole ? Column.ofIntArray(all) : Column.ofFloatArray(all);
  };
  const theirs = ({ guest, atom }: Added) => {
    const { atomicHierarchy, atomicConformation } = guest.source.unit.model;
    return { atoms: atomicHierarchy.atoms, conformation: atomicConformation, id: atom.id };
  };
  const nameOf = (one: Added) => theirs(one).atoms.label_atom_id.value(one.atom.id);
  const component = ({ guest }: Added) => guest.source.ref.residueName;
  const chainOf = (index: number) => `guest_${index + 1}`;
  const entityOf = (name: string) => `guest_${name}`;
  let last = 0;
  for (let row = 0; row < old._rowCount; row++) last = Math.max(last, old.id.value(row));
  const place = (axis: number) => (one: Added) => one.atom.places[0]![axis]!;
  const atom_site = {
    ...view,
    id: numbers(view.id, (one) => last + 1 + added.indexOf(one), true),
    type_symbol: texts(view.type_symbol, (one) =>
      String(theirs(one).atoms.type_symbol.value(one.atom.id)),
    ),
    label_atom_id: texts(view.label_atom_id, nameOf),
    auth_atom_id: texts(view.auth_atom_id, nameOf),
    label_comp_id: texts(view.label_comp_id, component),
    auth_comp_id: texts(view.auth_comp_id, component),
    label_alt_id: texts(view.label_alt_id, () => ''),
    label_asym_id: texts(view.label_asym_id, ({ index }) => chainOf(index)),
    label_entity_id: texts(view.label_entity_id, (one) => entityOf(component(one))),
    auth_seq_id: numbers(
      view.auth_seq_id,
      ({ guest: { source } }) =>
        source.unit.model.atomicHierarchy.residues.auth_seq_id.value(source.residue as never),
      true,
    ),
    B_iso_or_equiv: numbers(view.B_iso_or_equiv, (one) => {
      const { conformation, id } = theirs(one);
      return conformation.B_iso_or_equiv.value(id);
    }),
    occupancy: numbers(view.occupancy, (one) => {
      const { conformation, id } = theirs(one);
      return conformation.occupancy.value(id);
    }),
    Cartn_x: numbers(view.Cartn_x, place(0)),
    Cartn_y: numbers(view.Cartn_y, place(1)),
    Cartn_z: numbers(view.Cartn_z, place(2)),
  } as typeof old;

  const kinds = new Map(guests.map(({ source }) => [source.ref.residueName, source.unit.model]));
  const known = new Set(basic.chem_comp.id.toArray() as ArrayLike<string> as string[]);
  const components = [...kinds].flatMap(([name, { properties }]) => {
    const found = properties.chemicalComponentMap.get(name);
    return found && !known.has(name) ? [found] : [];
  });
  // `Table.concat` would copy the words of the file as they are, and not in the small letters by
  // which Mol* knows an amino acid.
  const more = <T extends object>(table: T, schema: object, added: readonly object[]): T => {
    if (added.length === 0) return table;
    const old = table as unknown as Table<never>;
    const rows = Array.from(
      { length: (table as unknown as { _rowCount: number })._rowCount },
      (_, row) => Table.getRow(old, row),
    );
    return Table.ofRows(schema as never, [...rows, ...added] as never) as unknown as T;
  };
  const made = await createModels(
    {
      ...basic,
      atom_site,
      chem_comp: more(basic.chem_comp, BasicSchema.chem_comp, components),
      entity: more(
        basic.entity,
        BasicSchema.entity,
        Array.from(kinds.keys(), (name) => ({
          id: entityOf(name),
          type: 'non-polymer',
          pdbx_description: [components.find(({ id }) => id === name)?.name ?? name],
        })),
      ),
      struct_asym: more(
        basic.struct_asym,
        BasicSchema.struct_asym,
        guests.map(({ source }, index) => ({
          id: chainOf(index),
          entity_id: entityOf(source.ref.residueName),
        })),
      ),
    },
    model.sourceData,
    ctx,
  );
  const result = made.representative;
  const count = result.atomicHierarchy.atoms._rowCount;
  if (count !== from.length) return none;
  Model.TrajectoryInfo.set(result, Model.TrajectoryInfo.get(model));
  predictLike(model, result);

  // Mol* has an order of its own.
  const { atomSourceIndex } = result.atomicHierarchy;
  const matches = new Int32Array(count);
  const parents = new Int32Array(count);
  const now = new Int32Array(count);
  for (let atom = 0; atom < count; atom++) {
    const row = atomSourceIndex.value(atom);
    matches[atom] = row < total ? from[row]! : -1;
    parents[atom] = from[row]!;
    // The old atoms by their numbers, and those of guests after them.
    now[row < total ? from[row]! : row] = atom;
  }
  const newOf = (atom: number) => now[atom]! as ElementIndex;
  const flags = (old: Uint8Array, guest: number) =>
    Uint8Array.from(matches, (match) => (match < 0 ? guest : old[match]!));
  const places = path.places.map((old, state) => {
    const out = new Float32Array(3 * count);
    for (let atom = 0; atom < total; atom++) {
      out.set(old.subarray(3 * atom, 3 * atom + 3), 3 * newOf(atom));
    }
    added.forEach(({ atom }, i) => out.set(atom.places[state]!, 3 * newOf(total + i)));
    return out;
  });
  const own = new Map(added.map(({ guest, atom }, i) => [keyOf(guest, atom.id), newOf(total + i)]));
  const parts = path.parts.map((part) => {
    const among = new Set(part);
    const guests = added.flatMap(({ guest }, i) =>
      among.has(guest.anchor) ? [newOf(total + i)] : [],
    );
    return [...part.map(newOf), ...guests];
  });
  return {
    model: result,
    path: {
      ...path,
      places,
      parts,
      kept: flags(path.kept, 1),
      leaving: flags(path.leaving, 0),
      arriving: flags(new Uint8Array(total), 1),
    },
    links: [
      ...links.map((link) => ({ ...link, ...inOrder(newOf(link.a), newOf(link.b)) })),
      ...guests.flatMap((guest) => linksOf(guest, own, newOf(guest.anchor))),
    ],
    matches,
    parents,
  };
}

const keyOf = (guest: Guest, atom: number) => `${guest.source.key}/${guest.anchor}/${atom}`;

const inOrder = (a: ElementIndex, b: ElementIndex) => (a < b ? { a, b } : { a: b, b: a });

/** The bonds within a guest, and the one that holds it. */
function linksOf(
  guest: Guest,
  own: ReadonlyMap<string, ElementIndex>,
  anchor: ElementIndex,
): Link[] {
  const { unit } = guest.source;
  const { a, b, edgeProps } = unit.bonds;
  const links: Link[] = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i]! >= b[i]!) continue;
    const ends = [a[i]!, b[i]!].map((index) => own.get(keyOf(guest, unit.elements[index]!)));
    if (ends[0] === undefined || ends[1] === undefined) continue;
    const [order, flag] = [edgeProps.order[i]!, edgeProps.flags[i]!];
    links.push({ ...inOrder(ends[0], ends[1]), order, flag });
  }
  const bound = own.get(keyOf(guest, guest.bound))!;
  links.push({ ...inOrder(bound, anchor), order: 1, flag: guest.flag });
  return links;
}

/** What the flagged atoms belong to, such as “oxygen molecule (OXY)”. */
export function componentsAmong(model: Model, flags: Uint8Array): string[] {
  const { atoms } = model.atomicHierarchy;
  const codes = new Set<string>();
  flags.forEach((flag, atom) => {
    if (flag) codes.add(atoms.label_comp_id.value(atom as ElementIndex));
  });
  return Array.from(codes, (code) => {
    const name = model.properties.chemicalComponentMap.get(code)?.name;
    if (!name || name === code) return code;
    // Many entries shout.
    return `${name === name.toUpperCase() ? name.toLowerCase() : name} (${code})`;
  });
}
