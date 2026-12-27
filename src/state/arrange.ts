import type { Command } from '../commands/types';
import type { ObjectSummary } from '../engine';

type Listed = Pick<ObjectSummary, 'name' | 'group'>;

/** A row of the panel that can be moved. */
export interface Movable {
  readonly kind: 'object' | 'group';
  readonly name: string;
}

export type Place = 'before' | 'after' | 'into';

export type Entry<T extends Listed> =
  | { readonly kind: 'object'; readonly name: string; readonly object: T }
  | { readonly kind: 'group'; readonly name: string; readonly members: readonly T[] };

/** Objects as the panel lists them: groups, and objects that are in none. */
export function entriesOf<T extends Listed>(objects: readonly T[]): Entry<T>[] {
  const entries: Entry<T>[] = [];
  const seen = new Set<string>();
  for (const object of objects) {
    const { name, group } = object;
    if (group === null) entries.push({ kind: 'object', name, object });
    else if (!seen.has(group)) {
      seen.add(group);
      const members = objects.filter((one) => one.group === group);
      entries.push({ kind: 'group', name: group, members });
    }
  }
  return entries;
}

/** The names that are listed next to `item`: the members of its group, or all that is in none. */
function siblingsOf(item: Movable, objects: readonly Listed[]): string[] {
  const group = groupOf(item, objects);
  if (group === null) return entriesOf(objects).map(({ name }) => name);
  return objects.filter((object) => object.group === group).map(({ name }) => name);
}

function groupOf({ kind, name }: Movable, objects: readonly Listed[]): string | null {
  if (kind === 'group') return null;
  return objects.find((object) => object.name === name)?.group ?? null;
}

/** The commands that put `item` before, after or into another row. */
export function moveNextTo(
  item: Movable,
  row: Movable,
  place: Place,
  objects: readonly Listed[],
): Command[] {
  const { name } = item;
  if (place === 'into') {
    if (item.kind === 'group' || groupOf(item, objects) === row.name) return [];
    return [{ name: 'group', args: { name: row.name, members: name } }];
  }
  const inGroup = groupOf(row, objects);
  // Groups can't be inside others, so one goes next to the whole group.
  const next: Movable =
    item.kind === 'group' && inGroup !== null ? { kind: 'group', name: inGroup } : row;
  if (next.name === name && next.kind === item.kind) return [];
  const siblings = siblingsOf(next, objects);
  const order = siblings.filter((one) => one !== name);
  order.splice(order.indexOf(next.name) + (place === 'after' ? 1 : 0), 0, name);

  const [from, to] = [groupOf(item, objects), groupOf(next, objects)];
  if (from !== to) {
    const change: Command =
      to === null
        ? { name: 'ungroup', args: { members: name } }
        : { name: 'group', args: { name: to, members: name } };
    return [change, { name: 'order', args: { names: order.join(' ') } }];
  }
  // Only the names between the old place and the new one change theirs.
  const first = order.findIndex((one, i) => one !== siblings[i]);
  if (first < 0) return [];
  const last = order.findLastIndex((one, i) => one !== siblings[i]);
  return [{ name: 'order', args: { names: order.slice(first, last + 1).join(' ') } }];
}

/** The same for one step up or down, or null at the end of the list. */
export function moveBy(
  item: Movable,
  step: -1 | 1,
  objects: readonly Listed[],
): readonly Command[] | null {
  const siblings = siblingsOf(item, objects);
  const name = siblings[siblings.indexOf(item.name) + step];
  if (name === undefined) return null;
  const isObject = objects.some((object) => object.name === name);
  const next: Movable = { kind: isObject ? 'object' : 'group', name };
  return moveNextTo(item, next, step < 0 ? 'before' : 'after', objects);
}
