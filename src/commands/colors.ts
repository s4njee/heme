import { RAMPS, type RampName, type Rgb } from '../engine';
import { closest } from '../util/closest';
import { CommandError } from './types';

/** PyMOL's named colours, with PyMOL's values. It has grey00 to grey99, and br0 to br9, as well. */
export const NAMED_COLORS: Readonly<Record<string, Rgb>> = {
  white: 0xffffff,
  black: 0x000000,
  grey: 0x808080,
  gray: 0x808080,
  red: 0xff0000,
  green: 0x00ff00,
  blue: 0x0000ff,
  yellow: 0xffff00,
  magenta: 0xff00ff,
  cyan: 0x00ffff,
  orange: 0xff8000,
  salmon: 0xff9999,
  pink: 0xffa6d9,
  purple: 0xbf00bf,
  slate: 0x8080ff,
  marine: 0x0080ff,
  teal: 0x00bfbf,
  forest: 0x339933,
  firebrick: 0xb22222,
  wheat: 0xfcd1a6,
  aquamarine: 0x80ffff,
  bluewhite: 0xd9d9ff,
  brightorange: 0xffb333,
  brown: 0xa6522b,
  chartreuse: 0x80ff00,
  chocolate: 0x8e391c,
  darksalmon: 0xba8c85,
  dash: 0xffff00,
  deepblue: 0x4040a6,
  deepolive: 0x99991a,
  deeppurple: 0x991a99,
  deepsalmon: 0xff6b6b,
  deepteal: 0x1a9999,
  density: 0x1a1a99,
  dirtyviolet: 0xb38080,
  greencyan: 0x40ffbf,
  hotpink: 0xff0080,
  lightblue: 0xbfbfff,
  lightmagenta: 0xff33cc,
  lightorange: 0xffcc80,
  lightpink: 0xffbfde,
  lightteal: 0x66b3b3,
  lime: 0x80ff80,
  limegreen: 0x00ff80,
  limon: 0xbfff40,
  olive: 0xc4b300,
  palecyan: 0xccffff,
  palegreen: 0xa6e6a6,
  paleyellow: 0xffff80,
  purpleblue: 0x8000ff,
  raspberry: 0xb34d66,
  ruby: 0x993333,
  sand: 0xb88c4d,
  skyblue: 0x3380cc,
  smudge: 0x8cb366,
  splitpea: 0x85bf00,
  tv_blue: 0x4d4dff,
  tv_green: 0x33ff33,
  tv_orange: 0xff8c26,
  tv_red: 0xff3333,
  tv_yellow: 0xffff33,
  violet: 0xff80ff,
  violetpurple: 0x8c4099,
  warmpink: 0xd93380,
  yelloworange: 0xffde5e,
  carbon: 0x33ff33,
  nitrogen: 0x3333ff,
  oxygen: 0xff4d4d,
  hydrogen: 0xe6e6e6,
  sulfur: 0xe6c640,
  phosphorus: 0xff8000,
  iron: 0xe06633,
  zinc: 0x7d80b0,
  magnesium: 0x8aff00,
  calcium: 0x3dff00,
  sodium: 0xab5cf2,
  potassium: 0x8f40d4,
  chlorine: 0x1ff01f,
  copper: 0xc88033,
  manganese: 0x9c7ac7,
  cobalt: 0xf090a0,
  nickel: 0x50d050,
  selenium: 0xffa100,
  fluorine: 0xb3ffff,
  bromine: 0xa62929,
  iodine: 0x940094,
  gold: 0xffd123,
  silver: 0xc0c0c0,
};

/** Names that `set_color` gave to colours. */
export type CustomColors = ReadonlyMap<string, Rgb>;

export function findColor(text: string, custom: CustomColors): Rgb | undefined {
  const wanted = text.trim().toLowerCase();
  const named = custom.get(wanted);
  if (named !== undefined) return named;
  if (Object.hasOwn(NAMED_COLORS, wanted)) return NAMED_COLORS[wanted];
  const hex = /^(?:#|0x)([0-9a-f]{6})$/.exec(wanted)?.[1];
  if (hex) return parseInt(hex, 16);
  const grey = /^gr[ae]y(\d\d)$/.exec(wanted)?.[1];
  if (grey) return fromParts([1, 1, 1].map(() => Number(grey) / 100));
  // From blue to red.
  const step = /^br(\d)$/.exec(wanted)?.[1];
  if (step) return fromParts([(1 + Number(step)) / 10, 0.1, 1 - Number(step) / 10]);
  return undefined;
}

export function parseColor(text: string, custom: CustomColors): Rgb {
  const found = findColor(text, custom);
  if (found !== undefined) return found;
  const suggestion = closest(text.trim().toLowerCase(), [
    ...custom.keys(),
    ...Object.keys(NAMED_COLORS),
  ]);
  throw new CommandError(
    `Unknown colour “${text.trim()}”. ${
      suggestion ? `Did you mean “${suggestion}”? You can also` : 'Use a name such as marine, or'
    } give a hex value such as #4a9ff0.`,
  );
}

/** `[1.0, 0.5, 0.0]` or `[255, 128, 0]`, as PyMOL allows, or any other colour. */
export function parseNewColor(text: string, custom: CustomColors): Rgb {
  const list = /^\s*[[(](.*)[\])]\s*$/s.exec(text)?.[1];
  if (list === undefined) return parseColor(text, custom);
  const parts = list.split(/[\s,]+/).filter(Boolean);
  const numbers = parts.map(Number);
  const most = numbers.some((part) => part > 1) ? 255 : 1;
  if (numbers.length !== 3 || !numbers.every((part) => part >= 0 && part <= most)) {
    throw new CommandError(
      'A colour needs three numbers for red, green and blue, from 0 to 1 or from 0 to 255, such as [1.0, 0.5, 0.0].',
    );
  }
  return fromParts(numbers.map((part) => part / most));
}

/** A name of a ramp, or names of colours: `blue_white_red`, or `blue white red`. */
export function parsePalette(text: string, custom: CustomColors): RampName | readonly Rgb[] {
  const wanted = text.trim().toLowerCase();
  const ramp = RAMPS.find((name) => name === wanted);
  if (ramp) return ramp;
  const words = wanted.split(/\s+/).flatMap((word) => namesIn(word, custom));
  if (words.length > 1) return words.map((word) => parseColor(word, custom));
  throw new CommandError(
    `Unknown palette “${text.trim()}”. Use ${RAMPS.join(', ')}, or at least two colours joined by _, such as blue_white_red.`,
  );
}

/** Some colours, such as tv_red, have a _ themselves, so the longest name that fits wins. */
function namesIn(text: string, custom: CustomColors): string[] {
  const parts = text.split('_');
  const names: string[] = [];
  while (parts.length > 0) {
    let size = parts.length;
    while (size > 1 && findColor(parts.slice(0, size).join('_'), custom) === undefined) size--;
    names.push(parts.splice(0, size).join('_'));
  }
  return names;
}

function fromParts(parts: readonly number[]): Rgb {
  // PyMOL's values are decimal, so 0.7 of 255 is meant to be 178.5, not a little less.
  return parts.reduce((sum, part) => sum * 256 + Math.round(part * 255 + 1e-9), 0);
}
