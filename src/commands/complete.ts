import { type ObjectSummary, RAMPS, REPRESENTATIONS } from '../engine';
import { SUGGESTIONS } from '../selection/keywords';
import { NAMED_COLORS } from './colors';
import { COMMANDS, commandNames, resolveName } from './registry';
import { SCHEME_NAMES } from './schemes';
import { SETTINGS } from './settings';
import { split } from './split';
import type { Param, ParamKind } from './types';

/** The names that exist right now. */
export interface Vocabulary {
  readonly objects: readonly Pick<ObjectSummary, 'name' | 'group' | 'chains' | 'ligands'>[];
  readonly selections: readonly string[];
  readonly measurements: readonly string[];
  readonly interactions: readonly string[];
  readonly densities: readonly string[];
  readonly colors: readonly string[];
  readonly scenes: readonly string[];
  readonly files: readonly string[];
  readonly scripts: readonly string[];
}

export interface Completion {
  /** Where the word begins that the options would replace. It goes on to the end of the text. */
  readonly start: number;
  readonly options: readonly string[];
}

/** What a parameter with one of these names stands for in every command. */
const KINDS: Readonly<Record<string, ParamKind>> = {
  selection: 'selection',
  selection1: 'selection',
  selection2: 'selection',
  selection3: 'selection',
  selection4: 'selection',
  mobile: 'selection',
  target: 'selection',
  representation: 'representation',
  object: 'object',
  color: 'color',
  background: 'color',
  helix_color: 'color',
  sheet_color: 'color',
  loop_color: 'color',
  palette: RAMPS,
};

const SWITCH = ['on', 'off'] as const;
const AMINO_ACIDS =
  'ALA ARG ASN ASP CYS GLN GLU GLY HIS ILE LEU LYS MET PHE PRO SER THR TRP TYR VAL HOH'.split(' ');

/** How the last word of `text`, which ends at the cursor, could go on. Null if nothing fits. */
export function complete(text: string, words: Vocabulary): Completion | null {
  const line = split(text.slice(text.lastIndexOf('\n') + 1), ';').at(-1)!;
  const command = line.trimStart();
  const at = (word: string) => text.length - word.length;

  if (command.startsWith('@')) {
    const word = command.slice(1).trimStart();
    return matching(word, words.scripts, at(word));
  }
  const [, name, rest] = /^(\S+)\s(.*)$/s.exec(command) ?? [];
  if (name === undefined || rest === undefined) {
    if (!command) return null;
    return matching(command, commandNames(), at(command));
  }
  let params: readonly Param[];
  try {
    params = COMMANDS[resolveName(name)].params as readonly Param[];
  } catch {
    return null;
  }

  const parts = split(rest, ',');
  let part = parts.at(-1)!;
  let param = params[parts.length - 1];
  const [, key, value] = /^\s*(\w+)\s*=(.*)$/s.exec(part) ?? [];
  const named = params.find((one) => one.name === key);
  if (named) [param, part] = [named, value!];
  const kind = param && (param.kind ?? KINDS[param.name]);
  if (!kind) return null;

  if (kind === 'selection') return completeSelection(part, words, at);
  const word = part.trimStart();
  return matching(word, wordsFor(kind, parts, words), at(word));
}

function wordsFor(kind: ParamKind, parts: readonly string[], words: Vocabulary): string[] {
  if (typeof kind !== 'string') return [...kind];
  const objects = objectNames(words);
  switch (kind) {
    case 'representation':
      return [...REPRESENTATIONS, 'cell', 'everything'];
    case 'color':
      return [...SCHEME_NAMES.map((name) => `by ${name}`), ...colors(words)];
    case 'object':
      return objects;
    case 'name':
      return [
        ...objects,
        ...words.selections,
        ...words.measurements,
        ...words.interactions,
        ...words.densities,
        'all',
      ];
    case 'interactions':
      return [...words.interactions];
    case 'density':
      return [...words.densities];
    case 'setting':
      return Object.keys(SETTINGS);
    case 'value': {
      const setting = parts[0]!.trim().toLowerCase();
      const values = Object.hasOwn(SETTINGS, setting) ? SETTINGS[setting]!.values : undefined;
      return values === 'color' ? colors(words) : [...(values ?? SWITCH)];
    }
    case 'command':
      return commandNames();
    case 'file':
      return [...words.files, ...words.scripts];
    case 'script':
      return [...words.scripts];
    case 'scene':
      return [...words.scenes];
    case 'selection':
      return [];
  }
}

const colors = (words: Vocabulary) => [...words.colors, ...Object.keys(NAMED_COLORS)];

const objectNames = ({ objects }: Vocabulary) => [
  ...new Set(objects.flatMap(({ name, group }) => (group ? [group, name] : [name]))),
];

function completeSelection(
  text: string,
  words: Vocabulary,
  at: (word: string) => number,
): Completion | null {
  const [, before = '', word = ''] = /^(.*?)([^\s()&|!+]*)$/s.exec(text) ?? [];
  const [, property] = /(\S+)\s+(?:\S*\+)?$/.exec(before) ?? [];
  const unique = (all: readonly string[]) => [...new Set(all)];
  switch (property?.toLowerCase().replace(/^\(+/, '')) {
    case 'chain':
    case 'c.':
      return matching(word, unique(words.objects.flatMap(({ chains }) => chains)), at(word));
    case 'resn':
    case 'r.': {
      const ligands = words.objects.flatMap((object) => object.ligands);
      return matching(word, unique([...ligands, ...AMINO_ACIDS]), at(word));
    }
    case 'ss':
      return matching(word, ['H', 'S', 'L'], at(word));
  }
  return matching(word, [...objectNames(words), ...words.selections, ...SUGGESTIONS], at(word));
}

function matching(word: string, all: readonly string[], start: number): Completion | null {
  const wanted = word.toLowerCase();
  const options = [...new Set(all)].filter((one) => one.toLowerCase().startsWith(wanted));
  if (options.length === 0 || (options.length === 1 && options[0] === word)) return null;
  return { start, options };
}

/** As much as all options have in common, in the first one's capitals. */
export function commonStart(options: readonly string[]): string {
  const [first = '', ...others] = options;
  let length = first.length;
  for (const other of others) {
    let same = 0;
    while (same < length && first[same]!.toLowerCase() === other[same]?.toLowerCase()) same++;
    length = same;
  }
  return first.slice(0, length);
}
