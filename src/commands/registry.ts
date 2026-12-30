import { fetchEntry, identify } from '../data/entries';
import {
  type Axis,
  CARTOON_STYLES,
  CLIP_MODES,
  LABEL_PROPERTIES,
  type Coloring,
  type Engine,
  type ObjectSummary,
  RAMPS,
  REPRESENTATIONS,
  type Representation,
  type SelectionSummary,
  SPECTRUM_PROPERTIES,
  type SpectrumProperty,
  type ViewOptions,
} from '../engine';
import { toHex } from '../engine/color';
import { NAMED_COLORS, parseColor, parseNewColor, parsePalette } from './colors';
import { closest } from '../util/closest';
import { count } from '../util/text';
import { parseLabel } from './labels';
import { namesIn, objectsIn } from './names';
import { objectName } from '../selection/names';
import { applyPreset, PRESET_NAMES, PRESETS } from './presets';
import {
  CARBON_COMMANDS,
  type CarbonCommand,
  SCHEME_ALIASES,
  SCHEME_NAMES,
  type SchemeName,
  SCHEMES,
} from './schemes';
import { ANALYSIS_COMMANDS } from './analysis-commands';
import { DENSITY_COMMANDS } from './density-commands';
import { LEARN_COMMANDS } from './learn-commands';
import { FIGURE_COMMANDS } from './figure-commands';
import { SESSION_COMMANDS } from './session-commands';
import { STRUCTURE_COMMANDS } from './structure-commands';
import { findSetting, setDrawing, SETTINGS } from './settings';
import { parseChoice, parseNumber, parseSwitch } from './values';
import {
  type CommandContext,
  CommandError,
  type CommandName,
  type CommandSpec,
  type Registry,
} from './types';

/** Any beginning of a name works too, as long as it fits only one. */
const REPRESENTATION_ALIASES: Readonly<Record<string, Representation>> = {
  nonbonded: 'nb_spheres',
};

/** `hide labels, dist01` is for the values of a measurement. Returns whether it was one. */
async function setValues(
  view: Engine,
  representation: Representation | null,
  name: string | undefined,
  labels: boolean,
): Promise<boolean> {
  const wanted = name?.trim().toLowerCase();
  const isOne = view.measurements().some((one) => one.name.toLowerCase() === wanted);
  if (representation !== 'labels' || !isOne) return false;
  await view.setDashes({ labels }, wanted);
  return true;
}

function parseRepresentation(text: string): Representation {
  const wanted = text
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  const exact = REPRESENTATIONS.find((r) => r === wanted) ?? REPRESENTATION_ALIASES[wanted];
  if (exact) return exact;
  const begun = wanted ? REPRESENTATIONS.filter((r) => r.startsWith(wanted)) : [];
  if (begun.length === 1) return begun[0]!;
  if (begun.length > 1) {
    throw new CommandError(`“${text.trim()}” could be ${begun.join(' or ')}. Type a little more.`);
  }
  throw new CommandError(
    `Unknown representation “${text.trim()}”. Heme can show ${REPRESENTATIONS.join(', ')} and cell.`,
  );
}

/** A line for each thing that a command can be given. */
function describeAll(choices: Readonly<Record<string, { readonly summary: string }>>): string {
  return Object.entries(choices)
    .map(([name, { summary }]) => `  ${name}: ${summary}`)
    .join('\n');
}

function prefixed<T>(choices: Readonly<Record<string, T>>, prefix: string): Record<string, T> {
  return Object.fromEntries(
    Object.entries(choices).map(([name, choice]) => [`${prefix}${name}`, choice]),
  );
}

const selection = { name: 'selection' } as const;
const SWITCH = ['on', 'off'] as const;

/** `by chain`, or PyMOL's `atomic`. Null for text that isn't meant as a scheme. */
function parseScheme(text: string): SchemeName | null {
  const wanted = text.trim().toLowerCase();
  if (wanted === 'atomic') return 'element';
  const [, scheme] = /^by\s+(.+)$/.exec(wanted) ?? [];
  if (!scheme) return null;
  const name = scheme.replace(/[\s-]+/g, '_');
  return SCHEME_ALIASES[name] ?? parseChoice(name, SCHEME_NAMES, 'way to colour by');
}

/** PyMOL's other names, and Heme's for predicted models. */
const PROPERTY_ALIASES: Readonly<Record<string, SpectrumProperty>> = {
  index: 'count',
  rank: 'count',
  id: 'count',
  plddt: 'b',
};

function carbonCommands(): Pick<Registry, CarbonCommand> {
  const entries = Object.entries(CARBON_COMMANDS).map(([name, color]) => {
    const spec: CommandSpec<CarbonCommand> = {
      name: name as CarbonCommand,
      summary: `Colour by element, with carbons in PyMOL’s ${color}.`,
      example: `${name} organic`,
      params: [selection],
      run: ({ engine }, args) =>
        engine().then((view) =>
          view.setColor(
            { kind: 'element', keepCarbons: false, carbon: NAMED_COLORS[color]! },
            args.selection ?? '',
          ),
        ),
    };
    return [name, spec];
  });
  return Object.fromEntries(entries) as Pick<Registry, CarbonCommand>;
}

export const COMMANDS: Registry = {
  fetch: {
    name: 'fetch',
    summary: 'Download a PDB entry, an AlphaFold model or a ligand by its ID.',
    example: 'fetch 4hhb',
    params: [{ name: 'code', required: true }, { name: 'name' }],
    async run(context, { code, name }) {
      const codes = code.split(/\s+/);
      if (codes.length > 1 && name) {
        throw new CommandError('Fetch one entry at a time to give it a name.');
      }
      const lines: string[] = [];
      for (const one of codes) lines.push(await fetchObject(context, one, name));
      return lines.join('\n');
    },
  },
  load: {
    name: 'load',
    summary: 'Show a file that you opened.',
    example: 'load model.pdb',
    params: [{ name: 'filename', required: true, kind: 'file' }, { name: 'object' }],
    async run({ engine, files, progress }, { filename, object }) {
      if (/\.pml$/i.test(filename))
        throw new CommandError(`That is a script. Use “run ${filename}”.`);
      if (/\.heme$/i.test(filename)) {
        throw new CommandError(`That is a session. Drag “${filename}” onto the window to open it.`);
      }
      const file = files.get(filename);
      const name = object ? objectName(object) : file.object;
      const view = await engine();
      progress(`Reading ${file.name}…`);
      return describe(await view.load(name, file, () => progress(`Drawing ${name}…`)));
    },
  },
  delete: {
    name: 'delete',
    summary:
      'Remove an object, a measurement, interactions or a density map, or the name of a selection.',
    example: 'delete 4hhb',
    params: [{ name: 'name', required: true, kind: 'name' }],
    async run({ engine }, { name }) {
      const view = await engine();
      for (const one of namesIn(view, name)) await view.remove(one);
    },
  },
  create: {
    name: 'create',
    summary: `Make a new object from part of another, or a copy of all of it. It looks the same, and can be changed on its own.
  source_state: only this state, rather than all`,
    example: 'create site, byres 4hhb within 5 of (4hhb and resn HEM and chain A)',
    params: [{ name: 'name', required: true }, selection, { name: 'source_state' }],
    run: (context, args) => makeObject(context, args, false),
  },
  extract: {
    name: 'extract',
    summary: 'Move part of an object into a new one.',
    example: 'extract hemes, resn HEM',
    params: [{ name: 'name', required: true }, selection, { name: 'source_state' }],
    run: (context, args) => makeObject(context, args, true),
  },
  remove: {
    name: 'remove',
    summary: 'Take atoms out of their objects for good. To hide them instead, use hide.',
    example: 'remove solvent',
    params: [{ name: 'selection', required: true }],
    async run({ engine, progress }, args) {
      const view = await engine();
      progress('Removing atoms…');
      return `Removed ${count(await view.removeAtoms(args.selection), 'atom')}.`;
    },
  },
  set_name: {
    name: 'set_name',
    summary: 'Give an object, selection, measurement or group another name.',
    example: 'set_name 4hhb, deoxy',
    params: [
      { name: 'old_name', required: true, kind: 'name' },
      { name: 'new_name', required: true },
    ],
    async run({ engine }, args) {
      const name = objectName(args.new_name);
      await (await engine()).rename(args.old_name, name);
      return `${args.old_name} is now called ${name}.`;
    },
  },
  group: {
    name: 'group',
    summary: 'Put objects in a group. Its name stands for all of them in other commands.',
    example: 'group globins, 4hhb 1mbn',
    params: [
      { name: 'name', required: true, kind: 'name' },
      { name: 'members', required: true, kind: 'object' },
    ],
    async run({ engine }, { name, members }) {
      const view = await engine();
      view.setGroup(namesOf(objectsIn(view, members)), objectName(name));
    },
  },
  ungroup: {
    name: 'ungroup',
    summary: 'Take objects out of their group, or all of a group’s.',
    example: 'ungroup 1mbn',
    params: [{ name: 'members', required: true, kind: 'object' }],
    async run({ engine }, { members }) {
      const view = await engine();
      view.setGroup(namesOf(objectsIn(view, members)), null);
    },
  },
  order: {
    name: 'order',
    summary: `List objects together, in the order given.
  sort: on for alphabetical order
  location: top, bottom, or current for where the first of them is`,
    example: 'order 1mbn 4hhb',
    params: [
      { name: 'names', required: true, kind: 'object' },
      { name: 'sort', kind: SWITCH },
      { name: 'location', kind: ['top', 'bottom', 'current'] },
    ],
    async run({ engine }, { names, sort, location }) {
      const view = await engine();
      const objects = namesOf(objectsIn(view, names));
      const sorted = sort !== undefined && parseSwitch(sort);
      const place = parseChoice(
        location ?? 'current',
        ['current', 'top', 'bottom'] as const,
        'location',
      );
      const byName = new Intl.Collator('en', { numeric: true });
      view.order(sorted ? objects.toSorted(byName.compare) : objects, place);
    },
  },
  enable: {
    name: 'enable',
    summary: 'Show an object, group or measurement that was turned off, or mark a selection.',
    example: 'enable 4hhb',
    params: [{ name: 'name', kind: 'name' }],
    run: ({ engine }, { name }) => engine().then((view) => setEnabled(view, name, true)),
  },
  disable: {
    name: 'disable',
    summary:
      'Turn an object, group or measurement off without removing it, or stop marking a selection.',
    example: 'disable 4hhb',
    params: [{ name: 'name', kind: 'name' }],
    run: ({ engine }, { name }) => engine().then((view) => setEnabled(view, name, false)),
  },
  show: {
    name: 'show',
    summary: 'Add a representation to a selection.',
    example: 'show sticks, resn HEM',
    params: [{ name: 'representation', required: true }, selection],
    async run({ engine, progress }, args) {
      if (isUnitCell(args.representation)) {
        return (await engine()).setUnitCell(true, args.selection ?? '');
      }
      const representation = parseRepresentation(args.representation);
      if (await setValues(await engine(), representation, args.selection, true)) return;
      progress(`Drawing ${representation}…`);
      await (await engine()).show(representation, args.selection ?? '');
    },
  },
  hide: {
    name: 'hide',
    summary:
      'Remove a representation, or everything, from a selection, or the labels from a measurement.',
    example: 'hide everything, chain B',
    params: [{ name: 'representation' }, selection],
    async run({ engine }, args) {
      const what = args.representation?.trim().toLowerCase() ?? 'everything';
      if (isUnitCell(what)) return (await engine()).setUnitCell(false, args.selection ?? '');
      const representation = what === 'everything' ? null : parseRepresentation(what);
      if (await setValues(await engine(), representation, args.selection, false)) return;
      await (await engine()).hide(representation, args.selection ?? '');
    },
  },
  as: {
    name: 'as',
    summary: 'Show one representation and hide the others.',
    example: 'as surface, chain A',
    params: [{ name: 'representation', required: true }, selection],
    async run({ engine, progress }, args) {
      const representation = parseRepresentation(args.representation);
      const view = await engine();
      progress(`Drawing ${representation}…`);
      // Draw the new one before taking the others away, so the view never goes blank.
      await view.show(representation, args.selection ?? '');
      for (const other of REPRESENTATIONS) {
        if (other !== representation) await view.hide(other, args.selection ?? '');
      }
    },
  },
  cartoon: {
    name: 'cartoon',
    summary:
      'Change the shape of cartoons: automatic, a tube, or a putty that is thicker where the B-factor is higher.',
    example: 'cartoon putty, 4hhb',
    params: [{ name: 'type', required: true, kind: CARTOON_STYLES }, { name: 'object' }],
    async run({ engine }, { type, object }) {
      const cartoonStyle = parseChoice(type, CARTOON_STYLES, 'cartoon type');
      await setDrawing(await engine(), { cartoonStyle }, object);
    },
  },
  preset: {
    name: 'preset',
    summary: `Give an object a ready-made look.
${describeAll(PRESETS)}`,
    example: 'preset ligand_sites, 4hhb',
    params: [{ name: 'name', required: true, kind: PRESET_NAMES }, { name: 'object' }],
    async run({ engine, progress }, { name, object }) {
      const wanted = name.trim().replace(/[\s-]+/g, '_');
      const preset = parseChoice(wanted, PRESET_NAMES, 'preset');
      const view = await engine();
      const objects = namesOf(object ? objectsIn(view, object) : view.objects());
      if (objects.length === 0) throw new CommandError('Load a structure first.');
      for (const one of objects) {
        progress(`Drawing ${one}…`);
        await applyPreset(view, preset, one);
      }
    },
  },
  label: {
    name: 'label',
    summary: `Write next to atoms what they are, or without an expression, take the labels away.
  expression: ${LABEL_PROPERTIES.join(', ')} or "text", with + between
What a whole residue or chain shares is written once for each.`,
    example: 'label resn HEM, resn+" "+resi',
    params: [selection, { name: 'expression', kind: LABEL_PROPERTIES }],
    async run({ engine }, args) {
      const parts = args.expression === undefined ? [] : parseLabel(args.expression);
      const labels = await (await engine()).label(args.selection ?? '', parts);
      if (parts.length > 0) return count(labels, 'label');
    },
  },
  color: {
    name: 'color',
    summary: `Colour a selection with a name, a hex value such as #4a9ff0, or by something:
${describeAll(prefixed(SCHEMES, 'by '))}`,
    example: 'color by hydrophobicity, chain A',
    params: [{ name: 'color', required: true }, selection],
    async run({ engine, progress, colors }, args) {
      const scheme = parseScheme(args.color);
      const coloring: Coloring = scheme
        ? SCHEMES[scheme].coloring
        : { kind: 'uniform', color: parseColor(args.color, colors) };
      const view = await engine();
      if (scheme === 'electrostatic') progress('Estimating the potential…');
      await view.setColor(coloring, args.selection ?? '');
    },
  },
  spectrum: {
    name: 'spectrum',
    summary: `Colour from low to high by ${SPECTRUM_PROPERTIES.join(', ')}.
  palette: ${RAMPS.join(', ')}, or colours such as blue_white_red
  minimum, maximum: the values of the first and last colour
  byres: on for one colour per residue`,
    example: 'spectrum b, blue_white_red, polymer, 10, 50',
    params: [
      { name: 'expression', kind: SPECTRUM_PROPERTIES },
      { name: 'palette' },
      selection,
      { name: 'minimum' },
      { name: 'maximum' },
      { name: 'byres', kind: SWITCH },
    ],
    async run({ engine, colors }, args) {
      const wanted = args.expression?.trim().toLowerCase() ?? 'count';
      const property = parseChoice(
        PROPERTY_ALIASES[wanted] ?? wanted,
        SPECTRUM_PROPERTIES,
        'property',
      );
      const [minimum, maximum] = (['minimum', 'maximum'] as const).map((name) =>
        args[name] === undefined ? undefined : parseNumber(args[name], name),
      );
      if (minimum !== undefined && maximum !== undefined && minimum >= maximum) {
        throw new CommandError('minimum has to be less than maximum.');
      }
      const coloring: Coloring = {
        kind: 'spectrum',
        property,
        palette: parsePalette(args.palette ?? 'rainbow', colors),
        byResidue: args.byres !== undefined && parseSwitch(args.byres),
        ...(minimum === undefined ? {} : { minimum }),
        ...(maximum === undefined ? {} : { maximum }),
      };
      await (await engine()).setColor(coloring, args.selection ?? '');
    },
  },
  set_color: {
    name: 'set_color',
    summary: 'Name a colour, from its red, green and blue. Other commands can use the name.',
    example: 'set_color heme_red, [0.7, 0.1, 0.15]',
    params: [
      { name: 'name', required: true },
      { name: 'rgb', required: true },
    ],
    async run({ colors }, { name, rgb }) {
      const wanted = name.trim().toLowerCase();
      if (!/^[a-z]\w*$/.test(wanted)) {
        throw new CommandError(
          'The name of a colour has to start with a letter, and have only letters, digits and _.',
        );
      }
      const color = parseNewColor(rgb, colors);
      colors.set(wanted, color);
      return `${wanted}: ${toHex(color)}`;
    },
  },
  'util.cbc': {
    name: 'util.cbc',
    summary: 'Colour by chain.',
    example: 'util.cbc',
    params: [selection],
    run: ({ engine }, args) =>
      engine().then((view) => view.setColor({ kind: 'chain' }, args.selection ?? '')),
  },
  'util.cnc': {
    name: 'util.cnc',
    summary: 'Colour by element, leaving carbons as they are.',
    example: 'util.cnc',
    params: [selection],
    run: ({ engine }, args) =>
      engine().then((view) =>
        view.setColor({ kind: 'element', keepCarbons: true }, args.selection ?? ''),
      ),
  },
  'util.cbss': {
    name: 'util.cbss',
    summary: 'Colour by secondary structure, with your own colours if you like.',
    example: 'util.cbss polymer, red, yellow, grey',
    params: [selection, { name: 'helix_color' }, { name: 'sheet_color' }, { name: 'loop_color' }],
    async run({ engine, colors }, args) {
      const given = { helix: args.helix_color, strand: args.sheet_color, loop: args.loop_color };
      const chosen = Object.fromEntries(
        Object.entries(given).flatMap(([part, color]) =>
          color ? [[part, parseColor(color, colors)]] : [],
        ),
      );
      await (await engine()).setColor({ kind: 'ss', colors: chosen }, args.selection ?? '');
    },
  },
  'util.chainbow': {
    name: 'util.chainbow',
    summary:
      'Colour each chain as a rainbow, from blue at the N-terminus to red at the C-terminus.',
    example: 'util.chainbow',
    params: [selection],
    run: ({ engine }, args) =>
      engine().then((view) => view.setColor(SCHEMES.rainbow.coloring, args.selection ?? '')),
  },
  ...carbonCommands(),
  ...STRUCTURE_COMMANDS,
  ...ANALYSIS_COMMANDS,
  ...DENSITY_COMMANDS,
  ...LEARN_COMMANDS,
  ...SESSION_COMMANDS,
  ...FIGURE_COMMANDS,
  set: {
    name: 'set',
    summary: `Change a setting of the view, or of an object. Without a value, turns it on.
${describeAll(SETTINGS)}`,
    example: 'set state, 2',
    params: [
      { name: 'name', required: true, kind: 'setting' },
      { name: 'value', kind: 'value' },
      { name: 'selection', kind: 'name' },
    ],
    async run({ engine, progress, colors }, { name, value, selection: object }) {
      const setting = findSetting(name);
      if (value === undefined && setting.values !== undefined) {
        throw new CommandError(`Missing value. Usage: ${usage('set')}`);
      }
      progress(`Changing ${name}…`);
      await setting.apply(await engine(), value ?? 'on', object, colors);
    },
  },
  select: {
    name: 'select',
    summary: 'Name a selection. Other commands can use the name.',
    example: 'select site, byres polymer within 4 of resn HEM',
    params: [{ name: 'name', required: true }, selection],
    async run({ engine }, args) {
      // As in PyMOL, a selection on its own is called sele.
      const [name, expression] =
        args.selection === undefined ? ['sele', args.name] : [args.name, args.selection];
      return describeSelection((await engine()).select(objectName(name), expression));
    },
  },
  deselect: {
    name: 'deselect',
    summary: 'Stop marking the selection. Its name still works.',
    example: 'deselect',
    params: [],
    run: ({ engine }) => engine().then((view) => view.deselect()),
  },
  zoom: {
    name: 'zoom',
    summary: 'Fit a selection to the view.',
    example: 'zoom resn HEM and chain A',
    params: [selection, { name: 'buffer' }],
    async run({ engine }, args) {
      const buffer = args.buffer === undefined ? undefined : parseNumber(args.buffer, 'buffer');
      (await engine()).zoom(args.selection ?? '', buffer);
    },
  },
  center: {
    name: 'center',
    summary: 'Move a selection to the middle, and turn around it from now on.',
    example: 'center resi 87 and chain A',
    params: [selection],
    run: ({ engine }, args) => engine().then((view) => view.center(args.selection ?? '')),
  },
  orient: {
    name: 'orient',
    summary: 'Fit a selection to the view with its longest side across.',
    example: 'orient chain A',
    params: [selection],
    run: ({ engine }, args) => engine().then((view) => view.orient(args.selection ?? '')),
  },
  reset: {
    name: 'reset',
    summary: 'Fit everything to the view, the way up that the file has it.',
    example: 'reset',
    params: [],
    run: ({ engine }) => engine().then((view) => view.resetView()),
  },
  turn: {
    name: 'turn',
    summary: 'Turn the scene around the x, y or z axis of the screen, in degrees.',
    example: 'turn y, 90',
    params: [
      { name: 'axis', required: true, kind: ['x', 'y', 'z'] },
      { name: 'angle', required: true },
    ],
    async run({ engine }, args) {
      const [axis, angle] = [parseAxis(args.axis), parseNumber(args.angle, 'angle')];
      (await engine()).turn(axis, angle);
    },
  },
  move: {
    name: 'move',
    summary: 'Slide the scene along the x, y or z axis of the screen, in ångströms.',
    example: 'move x, 10',
    params: [
      { name: 'axis', required: true, kind: ['x', 'y', 'z'] },
      { name: 'distance', required: true },
    ],
    async run({ engine }, args) {
      const [axis, distance] = [parseAxis(args.axis), parseNumber(args.distance, 'distance')];
      (await engine()).move(axis, distance);
    },
  },
  clip: {
    name: 'clip',
    summary:
      'Cut the scene open: move the near or far plane towards you, move both, or set the thickness of the slab.',
    example: 'clip near, -5',
    params: [
      { name: 'mode', required: true, kind: CLIP_MODES },
      { name: 'distance', required: true },
      selection,
    ],
    async run({ engine }, args) {
      const mode = parseChoice(args.mode, CLIP_MODES, 'mode');
      const distance = parseNumber(args.distance, 'distance');
      if (mode === 'slab' && distance <= 0) {
        throw new CommandError('A slab has to be thicker than 0 Å.');
      }
      (await engine()).clip(mode, distance, args.selection);
    },
  },
  rock: {
    name: 'rock',
    summary: 'Rock the scene from side to side, or stop.',
    example: 'rock on',
    params: [{ name: 'switch', kind: SWITCH }],
    run: ({ engine }, args) => engine().then((view) => setMotion(view, 'rock', args.switch)),
  },
  spin: {
    name: 'spin',
    summary: 'Spin the scene, or stop. PyMOL has no such command.',
    example: 'spin on',
    params: [{ name: 'switch', kind: SWITCH }],
    run: ({ engine }, args) => engine().then((view) => setMotion(view, 'spin', args.switch)),
  },
  mplay: {
    name: 'mplay',
    summary: 'Play the states of an object, or of all, over and over. set movie_fps says how fast.',
    example: 'mplay 1d3z',
    params: [{ name: 'object' }],
    once: true,
    async run({ engine, player }, { object }) {
      const view = await engine();
      const objects = object ? objectsIn(view, object) : view.objects();
      const able = objects.filter(({ states }) => states > 1);
      if (able.length === 0) {
        throw new CommandError(
          `${object ? `“${object}”` : 'No object'} has ${object ? 'only one state' : 'more than one state'}.`,
        );
      }
      for (const { name, allStates } of able) if (allStates) await view.setAllStates(name, false);
      // Movements that can glide don't need to be stepped through.
      const steps = [];
      for (const one of able) {
        if (view.canGlide(one.name)) await view.setMoving(one.name, true);
        else steps.push(one);
      }
      if (steps.length > 0) player.play(namesOf(steps));
    },
  },
  mstop: {
    name: 'mstop',
    summary: 'Stop playing states.',
    example: 'mstop',
    params: [{ name: 'object' }],
    once: true,
    async run({ engine, player }, { object }) {
      const view = await engine();
      const objects = object ? objectsIn(view, object) : view.objects();
      player.stop(object ? namesOf(objects) : undefined);
      for (const { name, moving } of objects) if (moving) await view.setMoving(name, false);
    },
  },
  bg_color: {
    name: 'bg_color',
    summary: 'Change the background of the 3D view, or set it back.',
    example: 'bg_color white',
    params: [{ name: 'color' }],
    async run({ engine, background, colors }, args) {
      const color = args.color === undefined ? background : parseColor(args.color, colors);
      await (await engine()).configure({ background: color });
    },
  },
  count_atoms: {
    name: 'count_atoms',
    summary: 'Count the atoms in a selection.',
    example: 'count_atoms chain A and name CA',
    params: [selection],
    once: true,
    run: ({ engine }, args) =>
      engine().then((view) => count(view.count(args.selection ?? ''), 'atom')),
  },
  help: {
    name: 'help',
    summary: 'List the commands, or explain one.',
    example: 'help show',
    params: [{ name: 'command', kind: 'command' }],
    once: true,
    async run(_context, { command }) {
      if (!command) {
        return `Commands: ${commandNames().join(', ')}. Type “help show” to read about one.`;
      }
      const wanted = command.trim().toLowerCase();
      if (!Object.hasOwn(COMMANDS, wanted) && Object.hasOwn(SETTINGS, wanted)) {
        return `${wanted} is a setting: ${SETTINGS[wanted]!.summary}.\nExample: ${settingExample(wanted)}`;
      }
      const name = resolveName(command);
      const { summary, example } = COMMANDS[name];
      return `${usage(name)}\n${summary}\nExample: ${example}`;
    },
  },
};

/** What to type to change a setting. */
function settingExample(name: string): string {
  const { values } = SETTINGS[name]!;
  if (values === undefined) return `set ${name}, on`;
  return values === 'color'
    ? `set ${name}, white`
    : values.length > 0
      ? `set ${name}, ${values[0]}`
      : `get ${name}`;
}

export function commandNames(): CommandName[] {
  return Object.keys(COMMANDS) as CommandName[];
}

export function usage(name: CommandName): string {
  const params = COMMANDS[name].params.map((p) =>
    'required' in p && p.required ? p.name : `[${p.name}]`,
  );
  return [name, params.join(', ')].filter(Boolean).join(' ');
}

/**
 * What PyMOL has besides, so that people learn that it isn't a typo. Some have something else to
 * use here.
 */
const NOT_HERE: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    `abort accept alias alphatoall alter_state alter api assign_stereo attach backward bond bones cache
    callout capture cartoon_ladder cd cealign centerofmass check cls coordset_smooth copy_to
    cycle_valence decline delete_states diagnostics edit edit_mode embed ending extra_fit fab feedback
    fetchm fit fix_chemistry flag focal_blur font fork forward fragment full_screen fuse
    get_angle get_area get_chains get_dihedral get_distance get_fastastr get_model get_names
    get_position get_property get_raw_alignment get_sasa_relative get_symmetry get_title
    get_type get_volume_colors gradient h_fill h_fix id_atom identify import index indicate
    intra_rms intra_rms_cur invert isodot isomesh isosurface join_states
    ls madd map_double map_halve map_new map_set map_trim mask mclear mcopy mdelete mdo mdump
    meter_reset middle minsert mmatrix morph mouse mpng mset mtoggle mview
    pbc_unwrap pbc_wrap phi_psi pi_interactions pop protect pseudoatom push_undo pwd quit
    ramp_new ramp_update read_mol2str read_molstr read_pdbstr rebond rebuild recolor
    reference refresh refresh_wizard remove_picked rename replace replace_wizard
    resume rewind sculpt_activate sculpt_iterate set_bond set_dihedral set_geometry set_key
    set_symmetry set_title slice_new smooth sort spawn stereo symmetry_copy sync system
    toggle torsion translate translate_atom rotate unbond undo_enable undo_disable uniquify
    unmask unpick unprotect unset unset_bond unset_deep update valence viewport volume
    volume_color volume_panel vdw_fit window wizard`
      .split(/\s+/)
      .map((name) => [name, '']),
  ),
  isomesh: 'Use density, which downloads the map too, and isolevel to change its level.',
  isosurface: 'Use density with “surface” as its style, and isolevel to change its level.',
  isodot: 'Use density.',
  map_new: 'Heme shows the maps of PDB entries. Use density.',
  cealign: 'Use super.',
  fit: 'Use align.',
  intra_rms: 'Use intra_fit, which tells the RMSD of every state.',
  intra_rms_cur: 'Use rmsf, which tells how far each residue strays.',
  rotate: 'Use turn, which moves the view and not the atoms.',
  translate: 'Use move, which moves the view and not the atoms.',
  get_distance: 'Use distance.',
  get_angle: 'Use angle.',
  get_dihedral: 'Use dihedral.',
  phi_psi: 'Use dihedral.',
  get_fastastr: 'Use “save sequence.fasta”.',
  get_chains: 'The Objects panel lists them, and so does “iterate name CA, chain”.',
  get_names: 'The Objects panel lists them.',
  alter: 'Heme can only read what is in a file. Use iterate for that.',
  unset: 'Use set with the usual value.',
  toggle: 'Use enable, disable, show or hide.',
  forward: 'Use “set state, 2”.',
  backward: 'Use “set state, 1”.',
  copy_to: 'Use create.',
  valence: 'Use “set valence, on”.',
  symmetry_copy: 'Use symexp.',
  replace: 'Use mutate, which keeps the backbone and shows what the new side chain runs into.',
  replace_wizard: 'Use mutate.',
  wizard: 'Heme has no wizards. For changing a residue, use mutate.',
  sculpt_activate: 'Heme doesn’t move atoms to relieve strain. mutate reports clashes instead.',
};

/** Exact name first, then any unambiguous beginning of one, as in PyMOL. */
export function resolveName(text: string): CommandName {
  const wanted = text.toLowerCase();
  const names = commandNames();
  const exact = names.find((name) => name === wanted);
  if (exact) return exact;
  if (Object.hasOwn(NOT_HERE, wanted)) {
    const instead = NOT_HERE[wanted] || 'It doesn’t support that yet.';
    throw new CommandError(`“${wanted}” is a PyMOL command that Heme doesn’t have. ${instead}`);
  }
  const matches = names.filter((name) => name.startsWith(wanted));
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) {
    throw new CommandError(`“${text}” could be ${matches.join(' or ')}. Type a little more.`);
  }
  const suggestion = closest(wanted, names);
  throw new CommandError(
    `Unknown command “${text}”.${suggestion ? ` Did you mean “${suggestion}”?` : ' Type “help” for a list.'}`,
  );
}

async function setEnabled(view: Engine, name: string | undefined, enabled: boolean): Promise<void> {
  if (!name || name.trim() === 'all') {
    for (const object of view.objects()) await view.setEnabled(object.name, enabled);
    return;
  }
  for (const word of name.trim().split(/\s+/)) {
    // A group remembers which of its members were on.
    const isGroup = view.objects().some(({ group }) => group?.toLowerCase() === word.toLowerCase());
    for (const one of isGroup ? [word] : namesIn(view, word)) await view.setEnabled(one, enabled);
  }
}

const namesOf = (objects: readonly ObjectSummary[]) => objects.map(({ name }) => name);

async function makeObject(
  { engine, progress }: CommandContext,
  args: { name: string; selection?: string; source_state?: string },
  move: boolean,
): Promise<string> {
  const view = await engine();
  const name = objectName(args.name);
  // As in PyMOL, 0 stands for all of them.
  const state =
    args.source_state === undefined ? 0 : parseNumber(args.source_state, 'source_state');
  progress(`Making ${name}…`);
  const options = state === 0 ? { move } : { move, state };
  const made = await view.create(name, args.selection ?? '', options);
  const parts = [count(made.atoms, 'atom'), count(made.chainCount, 'chain')];
  return `${made.name}: ${parts.slice(0, made.chainCount > 0 ? 2 : 1).join(', ')}`;
}

function isUnitCell(representation: string): boolean {
  return /^cells?$/i.test(representation.trim());
}

function parseAxis(text: string): Axis {
  return parseChoice(text, ['x', 'y', 'z'] as const, 'axis');
}

/** Without a word for it, turns the motion on if it is off, and off if it is on. */
function setMotion(
  view: Engine,
  motion: Exclude<ViewOptions['motion'], 'still'>,
  text: string | undefined,
): Promise<void> {
  const on = text === undefined ? view.view().motion !== motion : parseSwitch(text);
  return view.configure({ motion: on ? motion : 'still' });
}

export function describeSelection({ name, atoms, residues, chains }: SelectionSummary): string {
  if (atoms === 0) return `${name}: nothing`;
  return `${name}: ${count(atoms, 'atom')}, ${count(residues, 'residue')}, ${count(chains, 'chain')}`;
}

async function fetchObject(
  { engine, progress, opened }: CommandContext,
  code: string,
  name: string | undefined,
): Promise<string> {
  const entry = identify(code);
  if (!entry) {
    throw new CommandError(
      `“${code}” isn’t an ID that Heme knows. Use a PDB ID like 4hhb, a UniProt accession like P69905, or a ligand like HEM.`,
    );
  }
  const label = entry.id.toUpperCase();
  progress(`Downloading ${label}…`);
  const [view, source] = await Promise.all([
    engine(),
    fetchEntry(entry, (received, total) =>
      progress(
        `Downloading ${label}… ${megabytes(received)}${total ? ` of ${megabytes(total)}` : ''}`,
      ),
    ),
  ]);
  progress(`Reading ${label}…`);
  // PDB IDs are written small, as PyMOL does.
  const object = objectName(name ?? (entry.kind === 'pdb' ? entry.id.toLowerCase() : entry.id));
  const summary = await view.load(object, source, () => progress(`Drawing ${label}…`));
  opened({ code: entry.kind === 'pdb' ? entry.id.toLowerCase() : entry.id, title: summary.title });
  return describe(summary);
}

function megabytes(bytes: number): string {
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

function describe({ title, atoms, chainCount, states }: ObjectSummary): string {
  const parts = [count(atoms, 'atom')];
  if (chainCount > 0) parts.push(count(chainCount, 'chain'));
  if (states > 1) parts.push(count(states, 'state'));
  return `${title}: ${parts.join(', ')}`;
}
