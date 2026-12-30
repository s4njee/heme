import type { Engine } from '../engine';
import { objectName } from '../selection/names';
import { closest } from '../util/closest';
import { BYTE_ORDER_MARK } from '../util/csv';
import { count } from '../util/text';
import { FIGURE_COMMANDS } from './figure-commands';
import { toCsv } from './measured';
import { formatView, fromNumbers, toNumbers } from './matrix';
import { objectsIn } from './names';
import { formatScript } from './scripts';
import { findSetting } from './settings';
import {
  type CommandContext,
  CommandError,
  type CommandName,
  type Registry,
  type StoredScene,
} from './types';
import { parseChoice, parseNumber, parseSwitch } from './values';
import { LONGEST_LINK, toFile, toLink } from '../session/format';

type SessionCommand = Extract<
  CommandName,
  | 'undo'
  | 'redo'
  | 'run'
  | 'get'
  | 'scene'
  | 'view'
  | 'get_view'
  | 'set_view'
  | 'scene_order'
  | 'share'
  | 'reinitialize'
  | 'save'
>;

const SCENE_ACTIONS = ['recall', 'store', 'delete', 'rename', 'next', 'previous', 'list'] as const;
const VIEW_ACTIONS = ['recall', 'store', 'delete'] as const;
const LOCATIONS = ['top', 'bottom', 'current'] as const;
const OLD_ACTIONS: Readonly<Record<string, string>> = { clear: 'delete', update: 'store' };

function parseAction<T extends string>(text: string, actions: readonly T[]): T {
  const wanted = text.trim().toLowerCase();
  return parseChoice(OLD_ACTIONS[wanted] ?? wanted, actions, 'action');
}

function parseSteps(text: string | undefined): number {
  const steps = text === undefined ? 1 : parseNumber(text, 'steps');
  if (Number.isInteger(steps) && steps > 0) return steps;
  throw new CommandError('steps has to be a whole number, from 1.');
}

const FORMATS = { pdb: 'pdb', ent: 'pdb', cif: 'mmcif', mmcif: 'mmcif' } as const;

/** The scene that comes `by` places after the one that was shown last. */
function neighbour({ scenes, notes }: CommandContext, by: 1 | -1): string {
  const keys = [...scenes.keys()];
  const at = notes.scene === null ? -1 : keys.indexOf(notes.scene);
  if (at < 0) return by > 0 ? keys[0]! : keys.at(-1)!;
  return keys[(at + by + keys.length) % keys.length]!;
}

function find(map: ReadonlyMap<string, unknown>, key: string, kind: 'scene' | 'view'): string {
  const keys = [...map.keys()];
  const found = keys.find((one) => one.toLowerCase() === key.toLowerCase());
  if (found !== undefined) return found;
  if (keys.length === 0) {
    throw new CommandError(`No ${kind} is stored yet. Use “${kind} ${key}, store” first.`);
  }
  const suggestion = closest(key, keys);
  throw new CommandError(
    `There is no ${kind} called “${key}”.${suggestion ? ` Did you mean “${suggestion}”?` : ` There is ${keys.join(', ')}.`}`,
  );
}

function fasta(view: Engine, selection: string | undefined): string {
  const objects = selection ? objectsIn(view, selection) : view.objects();
  const entries = objects.flatMap(({ name }) =>
    view.sequences(name).flatMap(({ id, type, description, polymer, residues }) => {
      if (type === null) return [];
      const letters = residues
        .slice(0, polymer)
        .map(({ code }) => code)
        .join('');
      const lines = letters.match(/.{1,60}/g) ?? [];
      return [[`>${name}_${id}${description ? ` ${description}` : ''}`, ...lines].join('\n')];
    }),
  );
  if (entries.length === 0) {
    throw new CommandError('There is no protein, DNA or RNA to save the sequence of.');
  }
  return `${entries.join('\n')}\n`;
}

/** For the strip of scenes, at twice the size that it has there. */
const THUMBNAIL = { width: 256, height: 160 };

async function pictureOf(view: Engine, { thumbnail }: CommandContext): Promise<string> {
  try {
    const picture = await view.captureImage(THUMBNAIL);
    return await thumbnail({ ...picture, legends: [] });
  } catch {
    // The scene is worth keeping without.
    return '';
  }
}

export const SESSION_COMMANDS: Pick<Registry, SessionCommand> = {
  undo: {
    name: 'undo',
    summary: 'Take back the last command, or the last few. Turning the scene by hand stays.',
    example: 'undo',
    params: [{ name: 'steps' }],
    once: true,
    run: ({ session }, { steps }) => session.undo(parseSteps(steps)),
  },
  redo: {
    name: 'redo',
    summary: 'Do again what undo took back.',
    example: 'redo',
    params: [{ name: 'steps' }],
    once: true,
    run: ({ session }, { steps }) => session.redo(parseSteps(steps)),
  },
  run: {
    name: 'run',
    summary: `Run a script of commands that you opened, such as figure.pml. @figure.pml does the same.
  on_error: stop at the first mistake, or continue`,
    example: 'run figure.pml',
    params: [
      { name: 'filename', required: true, kind: 'script' },
      { name: 'on_error', kind: ['stop', 'continue'] },
    ],
    once: true,
    async run({ files, session }, { filename, on_error }) {
      const action = parseChoice(on_error ?? 'stop', ['stop', 'continue'] as const, 'on_error');
      return session.run(files.script(filename), { keepGoing: action === 'continue' });
    },
  },
  get: {
    name: 'get',
    summary: 'Tell what a setting is now, in general or of one object.',
    example: 'get stick_radius',
    params: [
      { name: 'name', required: true, kind: 'setting' },
      { name: 'selection', kind: 'object' },
    ],
    once: true,
    async run({ engine }, { name, selection }) {
      const setting = findSetting(name);
      return `${name.trim().toLowerCase()} = ${setting.read(await engine(), selection)}`;
    },
  },
  scene: {
    name: 'scene',
    summary: `Store how everything looks and from where, or go back to that. Colours, representations, labels, states and what is turned on belong to it.
  key: what to call the scene; new for the next number
  action: ${SCENE_ACTIONS.join(', ')}
  new_key: for rename`,
    example: 'scene active_site, store',
    params: [
      { name: 'key', kind: 'scene' },
      { name: 'action', kind: SCENE_ACTIONS },
      { name: 'new_key' },
    ],
    async run(context, args) {
      const { engine, scenes, notes } = context;
      const word = args.key?.trim() ?? '*';
      const moves = (['next', 'previous'] as const).find((one) => one === word.toLowerCase());
      const action =
        moves ?? parseAction(args.action ?? (word === '*' ? 'list' : 'recall'), SCENE_ACTIONS);
      const view = await engine();
      switch (action) {
        case 'store': {
          if (view.objects().length === 0) throw new CommandError('Load a structure first.');
          let key = objectName(word);
          if (word === '*' || word.toLowerCase() === 'new') {
            let n = 1;
            while (scenes.has(String(n).padStart(3, '0'))) n++;
            key = String(n).padStart(3, '0');
          }
          const snapshot = view.snapshot();
          // Going back to a scene never brings back objects, so it doesn't need their files.
          view.release(snapshot);
          scenes.set(key, { snapshot, picture: await pictureOf(view, context) });
          notes.scene = key;
          return `Stored the scene ${key}.`;
        }
        case 'list':
          return scenes.size === 0
            ? 'No scene is stored yet. Use “scene 001, store” to store one.'
            : `Scenes: ${[...scenes.keys()].join(', ')}`;
        case 'delete': {
          if (word === '*' || word.toLowerCase() === 'all') scenes.clear();
          else scenes.delete(find(scenes, word, 'scene'));
          return;
        }
        case 'rename': {
          const old = find(scenes, word, 'scene');
          if (!args.new_key) throw new CommandError('Missing new_key: the scene’s new name.');
          const key = objectName(args.new_key);
          if (key !== old && scenes.has(key)) {
            throw new CommandError(`There is a scene called “${key}” already.`);
          }
          const entries = [...scenes];
          scenes.clear();
          for (const [one, scene] of entries) scenes.set(one === old ? key : one, scene);
          if (notes.scene === old) notes.scene = key;
          return;
        }
        case 'next':
        case 'previous':
        case 'recall': {
          if (scenes.size === 0) find(scenes, 'name', 'scene');
          const key =
            action === 'recall'
              ? find(scenes, word, 'scene')
              : neighbour(context, action === 'next' ? 1 : -1);
          await view.recall(scenes.get(key)!.snapshot);
          notes.scene = key;
          return action === 'recall' ? undefined : `Scene ${key}`;
        }
      }
    },
  },
  scene_order: {
    name: 'scene_order',
    summary: `Put scenes in another order: that of the strip, of “scene next” and of movies.
  names: the scenes, with spaces between them, or * for all
  sort: on for alphabetical order
  location: top, bottom, or current for where the first of them is`,
    example: 'scene_order site overview, location=top',
    params: [
      { name: 'names', required: true, kind: 'scene' },
      { name: 'sort', kind: ['on', 'off'] },
      { name: 'location', kind: LOCATIONS },
    ],
    async run({ scenes }, { names, sort, location }) {
      const all = names.trim() === '*';
      const words = names.trim().split(/\s+/);
      const chosen = all ? [...scenes.keys()] : words.map((word) => find(scenes, word, 'scene'));
      if (sort !== undefined && parseSwitch(sort)) {
        chosen.sort(new Intl.Collator('en', { numeric: true }).compare);
      }
      const place = parseChoice(location ?? 'current', LOCATIONS, 'location');
      const entries = [...scenes];
      const moved = new Set(chosen);
      const rest = entries.filter(([key]) => !moved.has(key));
      const first = entries.findIndex(([key]) => moved.has(key));
      const at = { top: 0, current: first, bottom: rest.length }[place];
      const picked = [...moved].map((key) => [key, scenes.get(key)!] as const);
      scenes.clear();
      for (const [key, scene] of rest.toSpliced(
        at,
        0,
        ...picked.map(([k, v]) => [k, v] as [string, StoredScene]),
      )) {
        scenes.set(key, scene);
      }
    },
  },
  view: {
    name: 'view',
    summary: 'Store from where you look at the scene, or go back to that.',
    example: 'view front, store',
    params: [
      { name: 'key', required: true },
      { name: 'action', kind: VIEW_ACTIONS },
    ],
    async run({ engine, views }, { key, action }) {
      const wanted = parseAction(action ?? 'recall', VIEW_ACTIONS);
      if (wanted === 'store') {
        views.set(objectName(key), (await engine()).getView());
        return `Stored the view ${objectName(key)}.`;
      }
      const name = find(views, key.trim(), 'view');
      if (wanted === 'delete') views.delete(name);
      else (await engine()).setView(views.get(name)!);
    },
  },
  get_view: {
    name: 'get_view',
    summary: 'Tell from where you look at the scene, as a command to paste into a script.',
    example: 'get_view',
    params: [],
    once: true,
    async run({ engine }) {
      const view = await engine();
      const now = view.view();
      return formatView(toNumbers(view.getView(), now, now.clipping.depth));
    },
  },
  set_view: {
    name: 'set_view',
    summary: 'Look at the scene from where get_view said, in Heme or in PyMOL.',
    example: 'set_view (1,0,0, 0,1,0, 0,0,1, 0,0,-150, 0,0,0, 100,200, -45)',
    params: [{ name: 'view', required: true, rest: true }],
    async run({ engine }, args) {
      const text = args.view.replace(/[()[\]\\]/g, ' ').trim();
      const { view: to, lens } = fromNumbers(
        text
          .split(/[\s,]+/)
          .filter(Boolean)
          .map(Number),
      );
      const view = await engine();
      await view.configure(lens);
      view.setView(to);
    },
  },
  share: {
    name: 'share',
    summary:
      'Copy a link that opens this view. Everything is in the link itself, so nothing is stored anywhere.',
    example: 'share',
    params: [],
    once: true,
    async run({ session, copyText, page }) {
      const saved = await session.take();
      if (saved.commands.length === 0) throw new CommandError('There is nothing to share yet.');
      const [file] = saved.files;
      if (file) {
        throw new CommandError(
          `A link can’t hold files from your computer, such as ${file.name}. Use “save session.heme” and send that file instead.`,
        );
      }
      const link = await toLink(saved, page());
      if (link.length > LONGEST_LINK) {
        throw new CommandError(
          'That is too much for a link: some programs would cut it off. Use “save session.heme” and send that file instead.',
        );
      }
      const copied = await copyText(link);
      return copied
        ? `Copied a link to this view, ${link.length.toLocaleString('en')} characters long.`
        : `The browser didn’t let Heme copy the link, so here it is: ${link}`;
    },
  },
  reinitialize: {
    name: 'reinitialize',
    summary: 'Start over: close everything, and set everything back to how it was.',
    example: 'reinitialize',
    params: [],
    run: ({ session }) => session.reset(),
  },
  save: {
    name: 'save',
    summary: `Save a file. Its ending says what:
  .pdb, .cif: the atoms of a selection, where they are now
  .fasta: the sequences of an object, or of all
  .csv: the values of a measurement, or of all, for a spreadsheet
  .heme: everything as it is, to open again in Heme
  .pml: the commands so far, as a script. What undo took back isn’t in it
  .png: a picture, as png does`,
    example: 'save chain_a.pdb, 4hhb and chain A',
    params: [{ name: 'filename', required: true }, { name: 'selection' }],
    once: true,
    async run(context, { filename, selection }) {
      const { engine, download, session } = context;
      const name = filename.trim().split(/[\\/]/).at(-1)!;
      const ending = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase() ?? '';
      if (ending === 'png') return FIGURE_COMMANDS.png.run(context, { filename: name });
      if (ending === 'heme') {
        const saved = await session.take();
        if (saved.commands.length === 0) throw new CommandError('There is nothing to save yet.');
        download(name, await toFile(saved));
        return `Saved ${name}. Drop it on Heme to open it again.`;
      }
      if (ending === 'pml') {
        const commands = session.commands();
        if (commands.length === 0) throw new CommandError('There are no commands to save yet.');
        download(name, formatScript(commands));
        return `Saved ${name}, with ${count(commands.length, 'command')}.`;
      }
      const view = await engine();
      if (ending === 'fasta' || ending === 'fa') {
        download(name, fasta(view, selection));
        return `Saved ${name}.`;
      }
      if (ending === 'csv') {
        const wanted = selection?.trim().toLowerCase();
        const values = view
          .measuredValues()
          .filter((one) => !wanted || wanted === 'all' || one.name.toLowerCase() === wanted);
        if (values.length === 0) {
          throw new CommandError(
            selection
              ? `There is no measurement called “${selection.trim()}”. A .csv file has measurements in it.`
              : 'There are no measurements to save yet. Make some with distance, angle or dihedral.',
          );
        }
        download(name, BYTE_ORDER_MARK + toCsv(values));
        return `Saved ${name}, with ${count(values.length, 'value')}.`;
      }
      if (!Object.hasOwn(FORMATS, ending)) {
        throw new CommandError(
          `Heme can’t save “${name}”. The name has to end in .pdb, .cif, .fasta, .csv, .heme, .pml or .png.`,
        );
      }
      const format = FORMATS[ending as keyof typeof FORMATS];
      const file = view.exportAtoms(selection ?? '', format);
      download(name, file.text);
      return `Saved ${name}, with ${count(file.count, 'atom')}.`;
    },
  },
};
