import type { Art, CaptureOptions, Engine, Shot, ViewOptions } from '../engine';
import { captionOf } from '../analysis/caption';
import { citationsOf } from '../analysis/citation';
import { MOVIE_FORMATS, type MovieFormat } from '../media/encoder';
import { parseColor } from './colors';
import { objectsIn } from './names';
import {
  type CommandContext,
  CommandError,
  type CommandName,
  type PictureOptions,
  type Registry,
} from './types';
import { parseChoice, parseNumber, parseSwitch } from './values';

type FigureCommand = Extract<
  CommandName,
  | 'ray'
  | 'draw'
  | 'png'
  | 'copy_image'
  | 'lighting'
  | 'lamp'
  | 'look'
  | 'lens'
  | 'field'
  | 'hollows'
  | 'movie'
  | 'caption'
  | 'cite'
>;

/** What `dpi` is if it isn't said, for sizes in centimetres. */
const USUAL_DPI = 300;

/** Pixels, or centimetres and inches at a number of dots per inch, as PyMOL's `png` has it. */
function parseLength(text: string | undefined, name: string, dpi: number): number | undefined {
  if (text === undefined) return undefined;
  const [, value, unit = ''] = /^\s*([\d.]+)\s*(cm|mm|in|px)?\s*$/i.exec(text) ?? [];
  if (value === undefined) throw new CommandError(`${name} has to be a number, in pixels.`);
  const inches = { cm: 1 / 2.54, mm: 1 / 25.4, in: 1 }[unit.toLowerCase()];
  const pixels = Math.round(Number(value) * (inches === undefined ? 1 : inches * dpi));
  // PyMOL has 0 for the size of the view.
  if (pixels === 0) return undefined;
  if (pixels >= 16) return pixels;
  throw new CommandError(`${name} has to be at least 16 pixels.`);
}

function prepare(
  { notes }: CommandContext,
  args: { width?: string; height?: string },
  shadows: boolean,
): string {
  const width = parseLength(args.width, 'width', 72);
  const height = parseLength(args.height, 'height', 72);
  const picture: PictureOptions = {
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    shadows,
  };
  notes.picture = picture;
  const size = width || height ? ` of ${width ?? 'as many'} × ${height ?? 'as many'} pixels` : '';
  return `The next png saves a picture${size}${shadows ? ' with shadows' : ''}.`;
}

const TRANSPARENT = /^(transparent|none)$/i;

const parseBackground = (
  text: string,
  colors: CommandContext['colors'],
): NonNullable<CaptureOptions['background']> =>
  TRANSPARENT.test(text.trim()) ? 'transparent' : parseColor(text, colors);

/** Sets of light and gloss that go well together. */
export const LIGHTINGS = {
  matte: {
    label: 'Matte',
    summary: 'soft light without bright spots, as Heme starts',
    options: { ambient: 0.4, direct: 0.6, specular: 0 },
  },
  glossy: {
    label: 'Glossy',
    summary: 'bright spots, as on plastic models',
    options: { ambient: 0.35, direct: 0.7, specular: 1, shininess: 50 },
  },
  flat: {
    label: 'Flat',
    summary: 'light from all sides, so that only colours tell things apart',
    options: { ambient: 1, direct: 0, specular: 0 },
  },
} as const satisfies Record<
  string,
  { label: string; summary: string; options: Partial<ViewOptions> }
>;
export const LIGHTING_NAMES = Object.keys(LIGHTINGS) as (keyof typeof LIGHTINGS)[];

/** Looks for the whole picture, each with a ground that goes with it. */
export const WHOLE_LOOKS = {
  neon: { label: 'Neon', summary: 'edges that shine in the dark', background: 0x07060c },
  painting: {
    label: 'Painting',
    summary: 'washes of colour and ink on paper',
    background: 0xf6eedf,
  },
  glass: { label: 'Glass', summary: 'ribbons and surfaces that bend light', background: 0x101116 },
} as const satisfies Record<
  Exclude<Art, 'none'>,
  { label: string; summary: string; background: number }
>;
export const WHOLE_LOOK_NAMES = Object.keys(WHOLE_LOOKS) as (keyof typeof WHOLE_LOOKS)[];

export const MOVIE_KINDS = ['turntable', 'rock', 'scenes', 'movement'] as const;
/** To each side. */
const ROCK_DEGREES = 20;
const MOST_SECONDS = 120;
/** Larger ones take many megabytes, and browsers struggle to show them. */
export const LARGEST_GIF = 640;

export const FIGURE_COMMANDS: Pick<Registry, FigureCommand> = {
  ray: {
    name: 'ray',
    summary:
      'Choose the size of the next picture that png saves, in pixels, with shadows. Heme draws pictures as fast as the view, so there is nothing to wait for.',
    example: 'ray 1600, 1200',
    params: [{ name: 'width' }, { name: 'height' }],
    once: true,
    run: async (context, args) => prepare(context, args, true),
  },
  draw: {
    name: 'draw',
    summary: 'The same as ray, but without shadows.',
    example: 'draw 1600, 1200',
    params: [{ name: 'width' }, { name: 'height' }],
    once: true,
    run: async (context, args) => prepare(context, args, false),
  },
  png: {
    name: 'png',
    summary: `Save a picture of the view.
  width, height: in pixels, or such as 8cm; the size of the view if left out
  background: a colour, or transparent. A light one gets darker colours, so that they stand out
  legend: off to leave the legend out
  dpi: how many pixels an inch has in print, for sizes in cm or inches
  ray: 1 for shadows`,
    example: 'png figure.png, 1600, 1200, white',
    params: [
      { name: 'filename', required: true },
      { name: 'width' },
      { name: 'height' },
      { name: 'background' },
      { name: 'legend' },
      { name: 'dpi' },
      { name: 'ray' },
    ],
    once: true,
    async run({ engine, progress, colors, notes, save }, args) {
      let { width, background, legend } = args;
      // Before pictures had a size, the background came right after the filename.
      if (width !== undefined && !/^\s*[\d.]/.test(width)) {
        [background, legend, width] = [width, args.height ?? legend, undefined];
      }
      const height = width === undefined && args.width !== undefined ? undefined : args.height;
      const dpi = args.dpi === undefined ? USUAL_DPI : parseNumber(args.dpi, 'dpi');
      if (!(dpi >= 30 && dpi <= 2400)) throw new CommandError('dpi goes from 30 to 2400.');
      const inPrint =
        args.dpi !== undefined || [width, height].some((one) => /[cmi][mn]\s*$/i.test(one ?? ''));
      const size = {
        width: parseLength(width, 'width', dpi),
        height: parseLength(height, 'height', dpi),
      };
      const { picture: asked } = notes;
      const shadows = args.ray === undefined ? undefined : parseSwitch(args.ray);
      const options = {
        ...asked,
        ...(size.width === undefined ? {} : { width: size.width }),
        ...(size.height === undefined ? {} : { height: size.height }),
        ...(shadows === undefined ? {} : { shadows }),
        ...(background === undefined ? {} : { background: parseBackground(background, colors) }),
      };
      const view = await engine();
      const wanted = legend === undefined ? view.view().legend : parseSwitch(legend);
      progress('Drawing the picture…');
      const picture = await view.captureImage(options);
      const filename = `${args.filename.trim().replace(/\.png$/i, '')}.png`;
      const drawn = { ...picture, legends: wanted ? picture.legends : [] };
      const saved = await (inPrint ? save(filename, drawn, dpi) : save(filename, drawn));
      notes.picture = null;
      return `Saved ${filename}, ${saved.width} × ${saved.height} pixels.`;
    },
  },
  copy_image: {
    name: 'copy_image',
    summary: 'Copy a picture of the view, to paste it into a document or a slide.',
    example: 'copy_image 1600, 900, white',
    params: [{ name: 'width' }, { name: 'height' }, { name: 'background' }],
    once: true,
    async run({ engine, colors, copyPicture, progress }, args) {
      const [width, height] = (['width', 'height'] as const).map((name) =>
        parseLength(args[name], name, USUAL_DPI),
      );
      const { background } = args;
      const options = {
        ...(width === undefined ? {} : { width }),
        ...(height === undefined ? {} : { height }),
        ...(background === undefined ? {} : { background: parseBackground(background, colors) }),
      };
      const view = await engine();
      progress('Drawing the picture…');
      const picture = view
        .captureImage(options)
        .then((taken) => ({ ...taken, legends: view.view().legend ? taken.legends : [] }));
      const size = await copyPicture(picture);
      return `Copied a picture, ${size.width} × ${size.height} pixels.`;
    },
  },
  lighting: {
    name: 'lighting',
    summary: `Light the scene in one of these ways. “set ambient”, “set direct”, “set specular” and “set shininess” change them one by one.
${LIGHTING_NAMES.map((name) => `  ${name}: ${LIGHTINGS[name].summary}`).join('\n')}`,
    example: 'lighting glossy',
    params: [{ name: 'name', required: true, kind: LIGHTING_NAMES }],
    async run({ engine }, { name }) {
      const { options } = LIGHTINGS[parseChoice(name, LIGHTING_NAMES, 'kind of light')];
      await (await engine()).configure(options);
    },
  },
  look: {
    name: 'look',
    summary: `Give the whole picture a look: its light, colours, lines and background. This needs Heme’s own renderer.
  name: ${WHOLE_LOOK_NAMES.map((name) => `${name} (${WHOLE_LOOKS[name].summary})`).join(', ')}, or off`,
    example: 'look neon',
    params: [{ name: 'name', required: true, kind: [...WHOLE_LOOK_NAMES, 'off'] }],
    async run({ engine, background }, { name }) {
      const wanted = parseChoice(name, [...WHOLE_LOOK_NAMES, 'off'], 'look');
      const art = wanted === 'off' ? 'none' : wanted;
      const view = await engine();
      await view.configure({
        art,
        background: art === 'none' ? background : WHOLE_LOOKS[art].background,
      });
      if (art !== 'none' && !view.lamps('').light) {
        return 'This look can only be seen with Heme’s own renderer. Choose it under View options, Drawing.';
      }
    },
  },
  lens: {
    name: 'lens',
    summary: `Blur what is in front of and behind one distance, like a camera close to something small. This needs Heme’s own renderer.
  selection: what stays sharp. Without one, that is the middle of the view, wherever you go. “lens auto”, as at first, looks at the ligand in front and blurs whole molecules less. “lens off” makes everything sharp again.
“set lens_blur” changes how much it blurs.`,
    example: 'lens resn HEM and chain A',
    params: [{ name: 'selection' }],
    async run({ engine }, { selection = 'on' }) {
      const view = await engine();
      const lens = selection.trim() || 'on';
      if (lens === 'off') return view.configure({ lens: '' });
      if (lens !== 'on' && lens !== 'auto' && view.count(lens) === 0) {
        throw new CommandError(`Nothing matches “${lens}”.`);
      }
      await view.configure({ lens });
      if (!view.lamps('').light) {
        return 'A lens can only be seen with Heme’s own renderer. Choose it under View options, Drawing.';
      }
    },
  },
  field: {
    name: 'field',
    summary: `Draw the electric field as glowing lines, from positive charges to negative ones, with sparks that show which way it points. It is a rough estimate from charged groups, as with “color by electrostatic”. This needs Heme’s own renderer.
  selection: what the lines begin or end near. Without one, that is everything that is turned on. “field off” takes them away.
“set field_speed” changes how fast the sparks go, and 0 stops them.`,
    example: 'field resn HEM',
    params: [{ name: 'selection' }],
    async run({ engine, progress }, { selection = 'on' }) {
      const view = await engine();
      const field = selection.trim() || 'on';
      if (field === 'off') return view.configure({ field: '' });
      if (field !== 'on' && view.count(field) === 0) {
        throw new CommandError(`Nothing matches “${field}”.`);
      }
      progress('Following the field…');
      await view.configure({ field });
      const { lines, drawn } = view.field();
      if (!drawn) {
        return 'Field lines can only be seen with Heme’s own renderer. Choose it under View options, Drawing.';
      }
      if (lines > 0) return `Drew ${lines} field ${lines === 1 ? 'line' : 'lines'}.`;
      await view.configure({ field: '' });
      throw new CommandError(
        field === 'on'
          ? 'There are no field lines, because nothing here has charged groups.'
          : `No field lines begin or end near “${field}”.`,
      );
    },
  },
  hollows: {
    name: 'hollows',
    summary: `Fill channels, pockets and closed cavities with glowing mist, coloured by how wide they are. Ligands and water don’t count as walls, so what sits in a pocket is in the mist. Volumes are rough, as nothing says exactly where a pocket ends. This needs Heme’s own renderer.
  selection: what a hollow has to be near. Without one, the largest are filled. “hollows off” empties them.
“set hollow_width” changes how far apart walls may be: more is for large channels, such as those of chaperones.`,
    example: 'hollows resn HEM',
    params: [{ name: 'selection' }],
    async run({ engine, progress }, { selection = 'on' }) {
      const view = await engine();
      const hollows = selection.trim() || 'on';
      if (hollows === 'off') return view.configure({ hollows: '' });
      if (hollows !== 'on' && view.count(hollows) === 0) {
        throw new CommandError(`Nothing matches “${hollows}”.`);
      }
      progress('Looking for hollows…');
      await view.configure({ hollows });
      const { volumes, drawn } = view.hollows();
      if (!drawn) {
        return 'Hollows can only be seen with Heme’s own renderer. Choose it under View options, Drawing.';
      }
      if (volumes.length > 0) return describeHollows(volumes);
      await view.configure({ hollows: '' });
      throw new CommandError(
        hollows === 'on'
          ? 'There are no hollows here that a few water molecules would fit into.'
          : `There are no hollows near “${hollows}”.`,
      );
    },
  },
  lamp: {
    name: 'lamp',
    summary: `Let a ligand shine and light its pocket from within, while everything else gets darker. This needs Heme’s own renderer.
  selection: the residues that shine. Without one, the largest ligands do. “lamp auto”, as at first, leaves out small ones and dims the rest less. “lamp off” puts them out.
“set lamp_brightness” and “set lamp_color” change their light.`,
    example: 'lamp resn HEM and chain A',
    params: [{ name: 'selection' }],
    async run({ engine }, { selection = 'on' }) {
      const view = await engine();
      const lamp = selection.trim() || 'on';
      if (lamp === 'off') return view.configure({ lamp: '' });
      const { count, most, light } = view.lamps(lamp);
      if (count === 0) {
        throw new CommandError(
          lamp === 'on' || lamp === 'auto'
            ? 'There is no ligand to see that could shine. Name something else, as in “lamp resi 57”.'
            : `Nothing that can be seen matches “${lamp}”.`,
        );
      }
      await view.configure({ lamp });
      const lit = count === 1 ? 'One lamp is on' : `${count} lamps are on`;
      return light
        ? `${lit}${count === most ? ', as many as there can be' : ''}.`
        : `${lit}, but their light can only be seen with Heme’s own renderer. Choose it under Drawing options.`;
    },
  },
  movie: {
    name: 'movie',
    summary: `Save a movie, as .mp4, .webm or .gif.
  kind: turntable for once around, rock for from side to side, scenes for from each stored scene to the next, or movement for what morph made, there and back
  seconds: how long it takes
  width, height: in pixels
  fps: how many pictures a second`,
    example: 'movie turn.mp4, turntable, 8, 1280, 720',
    params: [
      { name: 'filename', required: true },
      { name: 'kind', kind: MOVIE_KINDS },
      { name: 'seconds' },
      { name: 'width' },
      { name: 'height' },
      { name: 'fps' },
    ],
    once: true,
    async run(context, args) {
      const { engine, progress, download, notes, player, createEncoder } = context;
      const filename = args.filename.trim();
      const format = parseFormat(filename);
      const kind = parseChoice(args.kind ?? 'turntable', MOVIE_KINDS, 'kind of movie');
      const shot = shotOf(kind, args.seconds, context);
      const usual = format === 'gif' ? [480, 270, 20] : [1280, 720, 30];
      const size = {
        width: even(parseLength(args.width, 'width', USUAL_DPI) ?? usual[0]!),
        height: even(parseLength(args.height, 'height', USUAL_DPI) ?? usual[1]!),
        frameRate: args.fps === undefined ? usual[2]! : parseNumber(args.fps, 'fps'),
      };
      const [most, fastest] = format === 'gif' ? [LARGEST_GIF, 50] : [3840, 60];
      if (Math.max(size.width, size.height) > most) {
        throw new CommandError(`A .${format} can be at most ${most} pixels wide or high.`);
      }
      if (!(size.frameRate >= 1 && size.frameRate <= fastest)) {
        throw new CommandError(`fps goes from 1 to ${fastest} for a .${format}.`);
      }
      const view = await engine();
      if (view.objects().length === 0) throw new CommandError('Load a structure first.');
      player.stop();
      const encoder = await createEncoder(format, size);
      const filming = new AbortController();
      notes.filming = filming;
      try {
        await view.film({
          ...{ shot, ...size, signal: filming.signal },
          async onFrame({ pixels, index, count }) {
            progress(`Filming… ${index + 1} of ${count}`);
            await encoder.add(pixels);
          },
        });
        progress('Writing the movie…');
        const movie = await encoder.finish();
        download(filename, movie);
        return `Saved ${filename}, ${size.width} × ${size.height} pixels, ${megabytes(movie.size)}.`;
      } catch (error) {
        encoder.close();
        if (filming.signal.aborted) throw new CommandError('Stopped. No movie was saved.');
        throw error;
      } finally {
        notes.filming = null;
      }
    },
  },
  caption: {
    name: 'caption',
    summary:
      'Write a legend for a figure of what is shown: which structures, how they are drawn and what the colours mean.',
    example: 'caption',
    params: [],
    once: true,
    run: async ({ engine }) => writeCaption(await engine()),
  },
  cite: {
    name: 'cite',
    summary: 'Tell what to cite: the article about a structure, its PDB entry, and the viewer.',
    example: 'cite 4hhb',
    params: [{ name: 'object' }],
    once: true,
    run: async ({ engine }, { object }) => writeCitations(await engine(), object).join('\n'),
  },
};

function describeHollows(volumes: readonly number[]): string {
  // Two digits are more than enough for something this rough.
  const [largest] = volumes.map((volume) => Number(volume.toPrecision(2)).toLocaleString('en'));
  return volumes.length === 1
    ? `Filled one hollow of about ${largest} Å³.`
    : `Filled ${volumes.length} hollows. The largest is about ${largest} Å³.`;
}

/** The legend of a figure that shows what the view does now. */
export function writeCaption(view: Engine): string {
  const shown = view.objects().filter(({ enabled }) => enabled);
  if (shown.length === 0) throw new CommandError('There is nothing on screen to describe.');
  return captionOf({
    objects: shown.map((object) => ({
      object,
      origin: view.origin(object.name),
      layers: view.appearance(object.name),
    })),
    interactions: view.interactions(),
    densities: view.densities(),
    measurements: view.measurements(),
    field: view.view().fieldLegend !== null,
    hollows: view.view().hollowsLegend !== null,
  });
}

/** What to cite for an object, or for all that are on screen. */
export function writeCitations(view: Engine, object?: string): readonly string[] {
  const objects = object
    ? objectsIn(view, object)
    : view.objects().filter(({ enabled }) => enabled);
  if (objects.length === 0) throw new CommandError('There is nothing on screen to cite.');
  return citationsOf(objects.map((one) => ({ object: one, origin: view.origin(one.name) })));
}

function parseFormat(filename: string): MovieFormat {
  const ending = /\.(\w+)$/.exec(filename)?.[1]?.toLowerCase();
  const format = MOVIE_FORMATS.find((one) => one === ending);
  if (format) return format;
  throw new CommandError('The name of a movie has to end in .mp4, .webm or .gif.');
}

/** Video formats work with blocks of two by two pixels. */
const even = (pixels: number) => Math.max(2, 2 * Math.round(pixels / 2));

function shotOf(
  kind: (typeof MOVIE_KINDS)[number],
  text: string | undefined,
  { scenes }: CommandContext,
): Shot {
  if (kind === 'scenes' && scenes.size < 2) {
    throw new CommandError('Store at least two scenes first, for the movie to go between.');
  }
  const usual = kind === 'scenes' ? scenes.size * 3 - 2 : kind === 'rock' ? 4 : 8;
  const seconds = text === undefined ? usual : parseNumber(text, 'seconds');
  if (!(seconds >= 0.5 && seconds <= MOST_SECONDS)) {
    throw new CommandError(`seconds goes from 0.5 to ${MOST_SECONDS}.`);
  }
  if (kind === 'movement') return { kind, seconds };
  if (kind !== 'scenes') {
    return { kind, seconds, degrees: kind === 'turntable' ? 360 : ROCK_DEGREES };
  }
  // It takes twice as long to get to a scene as it stays there.
  const hold = seconds / (scenes.size + 2 * (scenes.size - 1));
  const snapshots = [...scenes.values()].map(({ snapshot }) => snapshot);
  return { kind, scenes: snapshots, seconds: 2 * hold, hold };
}

const megabytes = (bytes: number) =>
  bytes < 1e5 ? `${Math.ceil(bytes / 1000)} kB` : `${(bytes / 1e6).toFixed(1)} MB`;
