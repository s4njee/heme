import {
  BASE_STYLES,
  type DashOptions,
  type DrawingOptions,
  type Engine,
  GRANULARITIES,
  type Granularity,
  HYDROGENS,
  LOOKS,
  type ObjectSummary,
  SURFACE_SHAPES,
  type Rgb,
  type ViewOptions,
} from '../engine';
import { toHex } from '../engine/color';
import { closest } from '../util/closest';
import { parseColor } from './colors';
import { objectsIn } from './names';
import { CommandError } from './types';
import { parseChoice, parseNumber, parseSwitch, parseVector } from './values';

/** Narrower lenses need the camera further away than Mol* lets it go. */
export const NARROWEST = 15;
export const WIDEST = 90;

interface Setting {
  readonly summary: string;
  /** What it can be, for Tab to complete. On or off if left out; none for numbers. */
  readonly values?: 'color' | readonly string[];
  apply(
    view: Engine,
    value: string,
    object: string | undefined,
    colors: ReadonlyMap<string, Rgb>,
  ): Promise<void>;
  /** What it is now, of an object or in general. */
  read(view: Engine, object: string | undefined): string;
}

const NUMBER = [] as const;

const onOff = (on: boolean) => (on ? 'on' : 'off');

/** A setting of how objects are drawn: of the one that is named, or of all. */
function drawing(
  summary: string,
  values: readonly string[] | undefined,
  parse: (value: string, view: Engine) => Partial<DrawingOptions>,
  read: (options: DrawingOptions) => string | number | boolean,
): Setting {
  return {
    summary,
    ...(values ? { values } : {}),
    apply: (view, value, object) => setDrawing(view, parse(value, view), object),
    read(view, object) {
      const now = read(view.drawing(object));
      return typeof now === 'boolean' ? onOff(now) : String(now);
    },
  };
}

function number(
  name: string,
  summary: string,
  key: {
    [K in keyof DrawingOptions]: DrawingOptions[K] extends number ? K : never;
  }[keyof DrawingOptions],
  [least, most, unit = '']: readonly [least: number, most: number, unit?: string],
): Setting {
  return drawing(
    summary,
    NUMBER,
    (value) => ({ [key]: between(value, name, least, most, unit) }),
    (options) => options[key],
  );
}

/** A setting of the whole view. */
function option(
  summary: string,
  parse: (on: boolean) => Partial<ViewOptions>,
  read: (options: ViewOptions) => boolean,
): Setting {
  return {
    summary,
    apply: (view, value) => view.configure(parse(parseSwitch(value))),
    read: (view) => onOff(read(view.view())),
  };
}

/** A setting of the light, from 0 to `most`. */
function light(
  name: 'ambient' | 'direct' | 'specular' | 'shininess',
  summary: string,
  most = 1,
): Setting {
  return {
    summary,
    values: NUMBER,
    apply: (view, value) => view.configure({ [name]: between(value, name, 0, most) }),
    read: (view) => String(view.view()[name]),
  };
}

/** A setting of the lines and labels of measurements. */
function dashes(
  summary: string,
  values: Setting['values'],
  parse: (value: string, colors: ReadonlyMap<string, Rgb>) => Partial<DashOptions>,
  read: (options: DashOptions) => string | number,
): Setting {
  return {
    summary,
    ...(values ? { values } : {}),
    apply: (view, value, name, colors) => view.setDashes(parse(value, colors), name),
    read: (view, name) => String(read(view.dashes(name))),
  };
}

/** A colour of labels, or one of the words in `without`, or whatever can be read best. */
function labelColor<K extends 'labelColor' | 'labelOutline' | 'labelBackground'>(
  summary: string,
  key: K,
  none: { readonly word: string; readonly value: DrawingOptions[K] },
): Setting {
  const usual = none.value === null ? none.word : 'default';
  return {
    summary,
    values: 'color',
    apply(view, value, object, colors) {
      const word = value.trim().toLowerCase();
      const chosen =
        word === none.word || (word === 'off' && none.word === 'none')
          ? none.value
          : word === 'default' || word === '-1'
            ? null
            : parseColor(value, colors);
      return setDrawing(view, { [key]: chosen }, object);
    },
    read(view, object) {
      const now = view.drawing(object)[key];
      return now === null ? usual : typeof now === 'number' ? toHex(now) : now;
    },
  };
}

function between(value: string, name: string, least: number, most: number, unit = ''): number {
  const number = parseNumber(value, name);
  if (number >= least && number <= most) return number;
  throw new CommandError(`${name} goes from ${least} to ${most}${unit}.`);
}

export async function setDrawing(
  view: Engine,
  change: Partial<DrawingOptions>,
  object: string | undefined,
): Promise<void> {
  if (!object || object === 'all') return view.setDrawing(change, undefined);
  for (const { name } of wholeObjects(view, object)) await view.setDrawing(change, name);
}

function wholeObjects(view: Engine, object: string): readonly ObjectSummary[] {
  try {
    return objectsIn(view, object);
  } catch {
    throw new CommandError(
      `There is no object called “${object}”. This changes whole objects, not selections.`,
    );
  }
}

/** PyMOL's label_size is in points, of which 14 is the usual. */
export const LABEL_POINTS = 14;

/** What `set` can change. docs/commands.md lists them, and what PyMOL has besides. */
export const SETTINGS: Readonly<Record<string, Setting>> = {
  state: {
    summary:
      'which model of an NMR ensemble to show, counting from 1. A movement can stay between two, as at 4.5',
    values: NUMBER,
    async apply(view, value, object) {
      const state = Number(value);
      const targets = chosen(view, object, ({ states }) => states > 1, 'more than one state');
      // Ensembles of different sizes are stepped through together until the shorter one ends.
      const able = object ? targets : targets.filter(({ states }) => state <= states);
      for (const { name } of able.length > 0 ? able : targets) await view.setState(name, state);
    },
    read: (view, object) => ofObjects(view, object, ({ state, place }) => String(place ?? state)),
  },
  all_states: {
    summary: 'on to draw every state at the same time, or off',
    async apply(view, value, object) {
      const all = parseSwitch(value);
      const targets = chosen(view, object, ({ states }) => states > 1, 'more than one state');
      for (const { name } of targets) await view.setAllStates(name, all);
    },
    read: (view, object) => ofObjects(view, object, ({ allStates }) => onOff(allStates)),
  },
  moving: {
    summary: 'on to have what morph made go there and back, over and over, or off',
    async apply(view, value, object) {
      const moving = parseSwitch(value);
      const targets = chosen(view, object, ({ between }) => !!between, 'two shapes to go between');
      for (const { name } of targets) await view.setMoving(name, moving);
    },
    read: (view, object) => ofObjects(view, object, ({ moving }) => onOff(!!moving)),
  },
  move_seconds: {
    summary: 'how long a movement takes from one end to the other, from 0.5 to 60',
    values: NUMBER,
    async apply(view, value) {
      await view.configure({ moveSeconds: between(value, 'move_seconds', 0.5, 60, ' seconds') });
    },
    read: (view) => String(view.view().moveSeconds),
  },
  movie_fps: {
    summary: 'how many states a second mplay shows, from 1 to 60',
    values: NUMBER,
    async apply(view, value) {
      await view.configure({ frameRate: between(value, 'movie_fps', 1, 60) });
    },
    read: (view) => String(view.view().frameRate),
  },
  assembly: {
    summary: 'which biological assembly to show, or off for what the file lists',
    values: ['1', 'off'],
    async apply(view, value, object) {
      const id = /^(?:off|none|0)$/i.test(value) ? null : value;
      const targets = chosen(
        view,
        object,
        ({ assemblies }) => assemblies.length > 0,
        'a biological assembly that differs from what its file lists',
      );
      for (const { name } of targets) await view.setAssembly(name, id);
    },
    read: (view, object) => ofObjects(view, object, ({ assembly }) => assembly ?? 'off'),
  },
  mouse_selection_mode: {
    summary: 'what a click selects: atoms, residues, chains, molecules or objects',
    values: GRANULARITIES,
    async apply(view, value) {
      // PyMOL's numbers. Heme has no segments apart from chains, nor C-alphas (3 and 6).
      const numbered = { 0: 'atom', 1: 'residue', 2: 'chain', 4: 'object', 5: 'molecule' } as const;
      const known = (numbered as Record<string, Granularity>)[value.trim()];
      const singular = value.trim().replace(/s$/i, '');
      await view.configure({
        granularity: known ?? parseChoice(singular, GRANULARITIES, 'selection mode'),
      });
    },
    read: (view) => view.view().granularity,
  },
  mouse_mode: {
    summary: 'what the mouse buttons do: simple, or pymol for its three-button mouse',
    values: ['simple', 'pymol'],
    async apply(view, value) {
      await view.configure({
        mouseMode: parseChoice(value, ['simple', 'pymol'] as const, 'mouse mode'),
      });
    },
    read: (view) => view.view().mouseMode,
  },
  orthoscopic: option(
    'on to draw near and distant things the same size, off for perspective',
    (on) => ({ projection: on ? 'orthographic' : 'perspective' }),
    ({ projection }) => projection === 'orthographic',
  ),
  field_of_view: {
    summary: `how wide the lens is, from ${NARROWEST} to ${WIDEST} degrees`,
    values: NUMBER,
    async apply(view, value) {
      const fieldOfView = between(value, 'field_of_view', NARROWEST, WIDEST, ' degrees');
      await view.configure({ fieldOfView });
    },
    read: (view) => String(view.view().fieldOfView),
  },
  depth_cue: option(
    'on to fade what is further away, or off',
    (fog) => ({ fog }),
    ({ fog }) => fog,
  ),
  ray_shadows: option(
    'on for shadows. PyMOL shows them only in pictures, Heme at once',
    (shadows) => ({ shadows }),
    ({ shadows }) => shadows,
  ),
  ray_trace_mode: {
    summary:
      '1 for a black line around everything, 2 for only the lines, 3 for lines and few shades, or 0. This shows at once as well',
    values: LOOKS.map((_, mode) => String(mode)),
    async apply(view, value) {
      const look = LOOKS[parseNumber(value, 'ray_trace_mode')];
      if (!look) throw new CommandError('ray_trace_mode is 0, 1, 2 or 3.');
      await view.configure({ look });
    },
    read: (view) => String(LOOKS.indexOf(view.view().look)),
  },
  ambient_occlusion_mode: {
    summary: 'on to darken corners and pockets, where less light would get, or off',
    // PyMOL has two ways to do this, 1 and 2.
    apply: (view, value) =>
      view.configure({ occlusion: value.trim() === '2' || parseSwitch(value) }),
    read: (view) => onOff(view.view().occlusion),
  },
  ambient: light('ambient', 'how bright the light from all sides is, from 0 to 1'),
  direct: light('direct', 'how bright the light from one side is, from 0 to 1'),
  specular: light('specular', 'how much things shine, from 0 to 1'),
  shininess: light('shininess', 'how small and sharp bright spots are, from 0 to 100', 100),
  ray_opaque_background: option(
    'off to leave the background out of pictures',
    (opaquePictures) => ({ opaquePictures }),
    ({ opaquePictures }) => opaquePictures,
  ),
  lamp_brightness: {
    summary: 'how bright the lamps are that lamp puts into the scene, from 0 to 3',
    values: NUMBER,
    apply: (view, value) =>
      view.configure({ lampBrightness: between(value, 'lamp_brightness', 0, 3) }),
    read: (view) => String(view.view().lampBrightness),
  },
  lamp_color: {
    summary: 'the colour of their light',
    values: 'color',
    apply: (view, value, _object, colors) =>
      view.configure({ lampColor: parseColor(value, colors) }),
    read: (view) => toHex(view.view().lampColor),
  },
  lens_blur: {
    summary: 'how much lens blurs what isn’t as far away as what is sharp, from 0 to 3',
    values: NUMBER,
    apply: (view, value) => view.configure({ lensBlur: between(value, 'lens_blur', 0, 3) }),
    read: (view) => String(view.view().lensBlur),
  },
  field_speed: {
    summary: 'how fast sparks go along the lines that field draws, from 0 (still) to 3',
    values: NUMBER,
    apply: (view, value) => view.configure({ fieldSpeed: between(value, 'field_speed', 0, 3) }),
    read: (view) => String(view.view().fieldSpeed),
  },
  hollow_width: {
    summary: 'how far apart the walls of what hollows fills may be, from 8 to 100 Å',
    values: NUMBER,
    apply: (view, value) =>
      view.configure({ hollowWidth: between(value, 'hollow_width', 8, 100, ' Å') }),
    read: (view) => String(view.view().hollowWidth),
  },
  bg_rgb: {
    summary: 'the background, as bg_color sets it',
    values: 'color',
    apply: (view, value, _object, colors) =>
      view.configure({ background: parseColor(value, colors) }),
    read: (view) => toHex(view.view().background),
  },
  transparency: number(
    'transparency',
    'how see-through surfaces are, from 0 to 1',
    'surfaceTransparency',
    [0, 1],
  ),
  cartoon_transparency: number(
    'cartoon_transparency',
    'the same for cartoons',
    'cartoonTransparency',
    [0, 1],
  ),
  stick_transparency: number(
    'stick_transparency',
    'the same for sticks',
    'stickTransparency',
    [0, 1],
  ),
  sphere_transparency: number(
    'sphere_transparency',
    'the same for spheres',
    'sphereTransparency',
    [0, 1],
  ),
  stick_radius: number('stick_radius', 'how thick sticks are, in ångströms', 'stickRadius', [
    0.02,
    1,
    ' Å',
  ]),
  line_width: number('line_width', 'how thick lines are', 'lineWidth', [0.5, 10]),
  sphere_scale: number(
    'sphere_scale',
    'how large spheres are; 1 is the van der Waals radius',
    'sphereScale',
    [0.05, 2],
  ),
  nb_spheres_size: number(
    'nb_spheres_size',
    'how large nb_spheres are, in ångströms',
    'smallSphereScale',
    [0.05, 2, ' Å'],
  ),
  cartoon_tube_radius: number(
    'cartoon_tube_radius',
    'how thick cartoon tubes are, in ångströms',
    'tubeRadius',
    [0.05, 2, ' Å'],
  ),
  label_size: {
    summary: `how large labels are, in points; ${LABEL_POINTS} is the usual`,
    values: NUMBER,
    apply: (view, value, object) =>
      setDrawing(
        view,
        { labelScale: between(value, 'label_size', 4, 72, ' points') / LABEL_POINTS },
        object,
      ),
    read: (view, object) =>
      String(Math.round(view.drawing(object).labelScale * LABEL_POINTS * 100) / 100),
  },
  label_color: labelColor(
    'the colour of labels, or default for black or white, whichever can be read best',
    'labelColor',
    { word: 'default', value: null },
  ),
  label_outline_color: labelColor(
    'the colour of the edge of their letters, default, or none',
    'labelOutline',
    { word: 'none', value: 'none' },
  ),
  label_bg_color: labelColor('the colour of a box behind them, or none', 'labelBackground', {
    word: 'none',
    value: null,
  }),
  label_placement_offset: {
    summary:
      'how far the labels of a selection, or the value of a measurement, are from their usual place: x, y and z in ångströms. Dragging a label sets this',
    values: NUMBER,
    async apply(view, value, target) {
      const offset = parseVector(value, 'label_placement_offset');
      if (!target) throw new CommandError('Say which labels to move, by a selection.');
      await view.offsetLabels(target, offset);
    },
    read(view, target) {
      if (!target) throw new CommandError('Say which label, by a selection.');
      return `[${view
        .labelOffset(target)
        .map((one) => one.toFixed(2))
        .join(', ')}]`;
    },
  },
  valence: drawing(
    'on to draw double bonds as two, and aromatic rings with dashes',
    undefined,
    (value) => ({ bondOrders: parseSwitch(value) }),
    ({ bondOrders }) => bondOrders,
  ),
  cartoon_fancy_helices: drawing(
    'on for helices with crisp, flat edges',
    undefined,
    (value) => ({ helices: parseSwitch(value) ? 'fancy' : 'plain' }),
    ({ helices }) => helices === 'fancy',
  ),
  cartoon_cylindrical_helices: drawing(
    'on to draw helices as cylinders',
    undefined,
    (value) => ({ helices: parseSwitch(value) ? 'cylinders' : 'plain' }),
    ({ helices }) => helices === 'cylinders',
  ),
  cartoon_bases: drawing(
    'how the bases of DNA and RNA look: rings or blocks',
    BASE_STYLES,
    (value) => ({ bases: parseChoice(value, BASE_STYLES, 'kind of base') }),
    ({ bases }) => bases,
  ),
  two_sided_lighting: drawing(
    'on to draw the inside of ribbons and surfaces where they are cut open',
    undefined,
    (value) => ({ twoSided: parseSwitch(value) }),
    ({ twoSided }) => twoSided,
  ),
  surface_shape: drawing(
    'excluded for where water can’t get, accessible for where its middle can, or gaussian for a smooth blob',
    SURFACE_SHAPES,
    (value) => ({ surfaceShape: parseChoice(value, SURFACE_SHAPES, 'surface shape') }),
    ({ surfaceShape }) => surfaceShape,
  ),
  surface_solvent: drawing(
    'PyMOL’s switch between accessible (on) and excluded (off)',
    undefined,
    (value) => ({ surfaceShape: parseSwitch(value) ? 'accessible' : 'excluded' }),
    ({ surfaceShape }) => surfaceShape === 'accessible',
  ),
  solvent_radius: number(
    'solvent_radius',
    'the radius of the water that surfaces are for, in ångströms',
    'solventRadius',
    [0.5, 5, ' Å'],
  ),
  hydrogens: drawing(
    'which hydrogens to draw: all, polar or none',
    HYDROGENS,
    (value) => {
      if (/^(on|off)$/i.test(value.trim())) {
        return { hydrogens: parseSwitch(value) ? 'all' : 'none' };
      }
      return { hydrogens: parseChoice(value, HYDROGENS, 'choice of hydrogens') };
    },
    ({ hydrogens }) => hydrogens,
  ),
  altloc: drawing(
    'which alternate location to draw where there are several, or all',
    ['A', 'B', 'all'],
    (value, view) => {
      if (/^all$/i.test(value.trim())) return { alternate: 'all' };
      const known = [...new Set(view.objects().flatMap(({ alternates }) => alternates))].sort();
      if (known.length === 0) throw new CommandError('No object has alternate locations.');
      // They can be told apart by case alone, though that is rare.
      const found =
        known.find((id) => id === value) ?? known.find((id) => id === value.toUpperCase());
      if (found) return { alternate: found };
      throw new CommandError(
        `There is no alternate location “${value}”. Use ${known.join(', ')} or all.`,
      );
    },
    ({ alternate }) => alternate,
  ),
  dash_color: dashes(
    'the colour of measurements: of one that is named, or of all',
    'color',
    (value, colors) => ({ color: parseColor(value, colors) }),
    ({ color }) => toHex(color),
  ),
  dash_length: dashes(
    'how long their dashes are, in ångströms. The gaps are as long',
    NUMBER,
    (value) => ({ length: between(value, 'dash_length', 0.05, 2, ' Å') }),
    ({ length }) => length,
  ),
  dash_radius: dashes(
    'how thick their dashes are, in ångströms',
    NUMBER,
    (value) => ({ radius: between(value, 'dash_radius', 0.01, 0.5, ' Å') }),
    ({ radius }) => radius,
  ),
  seq_view: option(
    'on to list the sequences under the 3D view, or off',
    (sequence) => ({ sequence }),
    ({ sequence }) => sequence,
  ),
  legend: option(
    'on to explain colours next to the scene, or off',
    (legend) => ({ legend }),
    ({ legend }) => legend,
  ),
  axes: option(
    'on to show which way x, y and z point, or off',
    (axes) => ({ axes }),
    ({ axes }) => axes,
  ),
};

/** The value for the object that is named, or for each. */
function ofObjects(
  view: Engine,
  object: string | undefined,
  read: (object: ObjectSummary) => string,
): string {
  const objects = object ? objectsIn(view, object) : view.objects();
  if (objects.length === 0) throw new CommandError('Load a structure first.');
  if (objects.length === 1) return read(objects[0]!);
  return objects.map((one) => `${read(one)} for ${one.name}`).join(', ');
}

/** PyMOL settings that people know, and what to use here instead. */
const INSTEAD: Readonly<Record<string, string>> = {
  dash_width: 'Use dash_radius.',
  dash_gap: 'Gaps are as long as the dashes, which dash_length sets.',
  cartoon_color: 'Use color with a selection.',
  stick_color: 'Use color with a selection.',
  sphere_color: 'Use color with a selection.',
  surface_color: 'Use color with a selection.',
  ribbon_color: 'Use color with a selection.',
  cartoon_ring_mode: 'Use cartoon_bases.',
  cartoon_nucleic_acid_mode: 'Use cartoon_bases.',
  fog: 'Use depth_cue.',
  ortho: 'Use orthoscopic.',
};

export function findSetting(name: string): Setting {
  const wanted = name.toLowerCase();
  const setting = Object.hasOwn(SETTINGS, wanted) ? SETTINGS[wanted] : undefined;
  if (setting) return setting;
  const instead = Object.hasOwn(INSTEAD, wanted) ? INSTEAD[wanted] : undefined;
  if (instead) throw new CommandError(`Heme has no setting “${name}”. ${instead}`);
  const names = Object.keys(SETTINGS);
  const suggestion = closest(wanted, names);
  throw new CommandError(
    `Heme has no setting “${name}” yet. ${suggestion ? `Did you mean “${suggestion}”?` : `It has ${names.join(', ')}.`}`,
  );
}

function chosen(
  view: Engine,
  object: string | undefined,
  fits: (object: ObjectSummary) => boolean,
  needed: string,
): readonly { name: string; states: number }[] {
  // The engine knows best what is wrong with an object that was named.
  if (object && object !== 'all') return objectsIn(view, object);
  const targets = view.objects().filter(fits);
  if (targets.length === 0) throw new CommandError(`No object has ${needed}.`);
  return targets;
}
