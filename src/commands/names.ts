import type { Engine, ObjectSummary } from '../engine';
import { matcher } from '../selection/patterns';
import { closest } from '../util/closest';
import { CommandError } from './types';

type Scene = Pick<Engine, 'objects' | 'selections' | 'measurements' | 'interactions' | 'densities'>;

/**
 * The objects that `text` names: one or several with spaces between, `all`, a group for its
 * members, or a pattern such as `4hh*`.
 */
export function objectsIn(view: Pick<Engine, 'objects'>, text: string): readonly ObjectSummary[] {
  const all = view.objects();
  const found = new Set<ObjectSummary>();
  for (const word of wordsIn(text)) {
    const matches = matcherFor(word);
    const some = all.filter(({ name, group }) => matches(name) || (group && matches(group)));
    if (some.length === 0) throw unknown(word, all);
    for (const object of some) found.add(object);
  }
  return [...found];
}

/** Every name that is in use. */
export const takenNames = (view: Scene): readonly string[] =>
  [...view.objects(), ...othersIn(view)].map(({ name }) => name);

const othersIn = (view: Scene) => [
  ...view.selections(),
  ...view.measurements(),
  ...view.interactions(),
  ...view.densities(),
];

/**
 * The same with selections, measurements, interactions and density maps, by name alone. For
 * `delete`, `enable` and `disable`.
 */
export function namesIn(view: Scene, text: string): readonly string[] {
  const all = view.objects();
  const others = othersIn(view);
  const found = new Set<string>();
  for (const word of wordsIn(text)) {
    const matches = matcherFor(word);
    const some = [
      ...others.filter(({ name }) => matches(name)),
      ...all.filter(({ name, group }) => matches(name) || (group && matches(group))),
    ];
    if (some.length === 0) throw unknown(word, [...all, ...others]);
    for (const { name } of some) found.add(name);
  }
  return [...found];
}

function wordsIn(text: string): string[] {
  return text.trim().split(/\s+/).filter(Boolean);
}

function matcherFor(word: string): (name: string) => boolean {
  if (word.toLowerCase() === 'all') return () => true;
  return matcher([{ kind: 'wildcard', text: word }], false);
}

function unknown(word: string, all: readonly { readonly name: string }[]): CommandError {
  const suggestion = closest(
    word,
    all.map(({ name }) => name),
  );
  return new CommandError(
    `There is no object called “${word}”.${suggestion ? ` Did you mean “${suggestion}”?` : ''}`,
  );
}

/** `stem` with the first number after it that is free: dist01, dist02 and so on. */
export function numbered(stem: string, taken: readonly string[]): string {
  for (let n = 1; ; n++) {
    const name = `${stem}${String(n).padStart(2, '0')}`;
    if (!taken.includes(name)) return name;
  }
}

/** `name`, or with a number after it if that is taken: 4hhb_2, 4hhb_3 and so on. */
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((one) => one.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const stem = name.replace(/_\d+$/, '');
  let number = 2;
  while (used.has(`${stem}_${number}`.toLowerCase())) number++;
  return `${stem}_${number}`;
}
