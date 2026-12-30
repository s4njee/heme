import { type Box, fetchMap, findMap } from '../data/density';
import { DENSITY_STYLES, type DensityStyle, type DensitySummary, type Engine } from '../engine';
import { levelText, MAP_NAMES } from '../engine/density';
import { densitySupport, insideContour } from '../learn/density';
import { objectName } from '../selection/names';
import { CommandError, type CommandName, type Registry } from './types';
import { parseChoice, parseNumber } from './values';

type DensityCommand = Extract<CommandName, 'density' | 'isolevel' | 'contour'>;

/** In ångströms. Everything up to this far from the atoms is downloaded at once. */
export const FURTHEST = 5;
const NEAREST = 0.5;
const USUAL_RADIUS = 2;
/** A larger box comes at so little detail that its mesh would mislead. */
const WIDEST = 120;
const DEFAULT_NAME = 'density';

function parseRadius(text: string): number {
  const radius = parseNumber(text, 'radius');
  if (radius >= NEAREST && radius <= FURTHEST) return radius;
  throw new CommandError(`radius goes from ${NEAREST} to ${FURTHEST} Å.`);
}

const parseStyle = (text: string) => parseChoice(text, DENSITY_STYLES, 'way to draw density');

const STYLES = 'mesh, surface or mist, which glows and needs Heme’s own renderer';

/** Said where mist was asked for and Mol* draws something else instead. */
const noMist = (view: Engine, style: DensityStyle | undefined) =>
  style === 'mist' && !view.lamps('').light
    ? 'Mist can only be seen with Heme’s own renderer. Choose it under View options, Drawing.'
    : undefined;

const name = { name: 'name', kind: 'density' } as const;

export const DENSITY_COMMANDS: Pick<Registry, DensityCommand> = {
  density: {
    name: 'density',
    summary: `Show the electron density that a PDB entry was built from, or its cryo-EM map. For a crystal that is 2Fo–Fc in blue, and Fo–Fc in green and red under a second name that ends in _diff.
  selection: of one object. Of a cryo-EM entry, the whole map is shown if left out
  level: in σ for a crystal, usually 1, or in the units of a cryo-EM map
  radius: how far from the atoms to draw it, up to ${FURTHEST} Å
  style: ${STYLES}`,
    example: 'density resn HEM, 1.5, 2',
    params: [
      { name: 'selection' },
      { name: 'level' },
      { name: 'radius' },
      { name: 'style', kind: DENSITY_STYLES },
      name,
    ],
    async run({ engine, progress }, args) {
      const level = args.level === undefined ? undefined : parseNumber(args.level, 'level');
      const radius = args.radius === undefined ? undefined : parseRadius(args.radius);
      const style = args.style === undefined ? undefined : parseStyle(args.style);
      const called = args.name ? objectName(args.name) : DEFAULT_NAME;
      const selection = args.selection ?? '';
      const view = await engine();
      const site = view.densitySite(selection);
      progress(`Looking for the map of ${site.entry}…`);
      const source = await findMap(site.entry);
      checkLevel(level, source.kind);
      const all = source.kind === 'em' && site.whole;
      const data = await fetchMap(source, all ? null : boxAround(site.box), (received) =>
        progress(`Downloading the map… ${(received / 1e6).toFixed(1)} MB`),
      );
      progress('Drawing the density…');
      const shown = await view.showDensity({
        name: called,
        selection,
        entry: source.id,
        data,
        usualLevel: source.level,
        ...(level === undefined ? {} : { level }),
        radius: radius ?? (all ? null : USUAL_RADIUS),
        style: style ?? (all ? 'surface' : 'mesh'),
      });
      // A whole map can reach far beyond the part of it that the file lists.
      if (radius === undefined && all) view.zoom('');
      return [describe(view, shown), noMist(view, style)].filter(Boolean).join('\n');
    },
  },
  isolevel: {
    name: 'isolevel',
    summary:
      'Change where a density map is drawn. Higher shows only the clearest parts, and lower shows more, noise as well.',
    example: 'isolevel density, 1.5',
    params: [
      { ...name, required: true },
      { name: 'level', required: true },
    ],
    async run({ engine }, args) {
      const level = parseNumber(args.level, 'level');
      const view = await engine();
      const wanted = args.name.trim().toLowerCase();
      const one = view.densities().find((each) => each.name.toLowerCase() === wanted);
      if (one) checkLevel(level, one.map === 'em' ? 'em' : 'x-ray');
      await view.changeDensity({ level }, args.name.trim());
    },
  },
  contour: {
    name: 'contour',
    summary: `Change how density maps are drawn.
  style: ${STYLES}
  radius: how far from the atoms, up to ${FURTHEST} Å
  name: which map, or all of them if left out`,
    example: 'contour surface, 3',
    params: [{ name: 'style', required: true, kind: DENSITY_STYLES }, { name: 'radius' }, name],
    async run({ engine }, args) {
      const style = parseStyle(args.style);
      const radius = args.radius === undefined ? undefined : parseRadius(args.radius);
      const change = { style, ...(radius === undefined ? {} : { radius }) };
      const view = await engine();
      await view.changeDensity(change, args.name?.trim() || undefined);
      return noMist(view, style);
    },
  },
};

function checkLevel(level: number | undefined, kind: 'x-ray' | 'em'): void {
  if (level === undefined || kind === 'em') return;
  if (level <= 0 || level > 20) throw new CommandError('level goes from above 0 to 20 σ.');
}

/** With room for any radius, so that changing it needs no other download. */
function boxAround({ low, high }: Box): Box {
  if (low.some((value, axis) => high[axis]! - value > WIDEST)) {
    throw new CommandError(
      `That is more than ${WIDEST} Å across, too much to show density around. Choose a chain or a ligand.`,
    );
  }
  const margin = FURTHEST + 1;
  return {
    low: low.map((value) => value - margin) as unknown as Box['low'],
    high: high.map((value) => value + margin) as unknown as Box['high'],
  };
}

export const COARSE =
  'This is a coarse view of a large map. Show it around a part of the structure to see all of its detail.';

function describe(view: Engine, shown: readonly DensitySummary[]): string {
  const maps = shown.map((one) => {
    const sign = one.map === 'fo-fc' ? '±' : '';
    return `${one.name}: ${MAP_NAMES[one.map]} of ${one.entry.toUpperCase()} at ${sign}${levelText(one)}`;
  });
  const main = shown.find(({ map }) => map !== 'fo-fc');
  if (main?.coarse) return [...maps, COARSE].join('\n');
  const heights = main ? view.densityAt(main.name) : [];
  const verdict =
    main?.map === 'em' ? insideContour(heights, main.level) : densitySupport(heights)?.text;
  return [...maps, ...(verdict ? [verdict] : [])].join('\n');
}
