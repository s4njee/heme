import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { BACKBONE_KINDS, CONTACT_KINDS, type Rgb } from '../../src/engine/types';
import { onRamp } from '../../src/engine/color';
import {
  MOLECULE_PALETTE as palette,
  VIEWPORT_BACKGROUND,
} from '../../src/ui/theme/molecule-colors';

type Triple = readonly [number, number, number];

const channels = (color: Rgb) => [16, 8, 0].map((shift) => ((color >> shift) & 255) / 255);
const linear = (color: Rgb) =>
  channels(color).map((c) =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4,
  ) as unknown as Triple;

function contrast(a: Rgb, b: Rgb): number {
  const [dark, light] = [a, b]
    .map((color) => {
      const [r, g, b] = linear(color);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    })
    .sort((x, y) => x - y) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** Machado, Oliveira and Fernandes (2009), for each kind of cone missing. */
const VISIONS = {
  usual: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [
    0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998,
  ],
  deuteranopia: [
    0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881,
  ],
  tritanopia: [
    1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039,
  ],
};

/** In OKLab, where equal distances look about equally large. */
function distance(a: Rgb, b: Rgb, vision: readonly number[]): number {
  const [p, q] = [a, b].map((color) => {
    const seen = multiply(vision, linear(color)).map((c) => Math.min(1, Math.max(0, c)));
    const cones = multiply(
      [
        0.4122214708, 0.5363325363, 0.0514459929, 0.2119034982, 0.6806995451, 0.1073969566,
        0.0883024619, 0.2817188376, 0.6299787005,
      ],
      seen as unknown as Triple,
    ).map(Math.cbrt) as unknown as Triple;
    return multiply(
      [
        0.2104542553, 0.793617785, -0.0040720468, 1.9779984951, -2.428592205, 0.4505937099,
        0.0259040371, 0.7827717662, -0.808675766,
      ],
      cones,
    );
  }) as [Triple, Triple];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

function multiply(m: readonly number[], [x, y, z]: Triple): Triple {
  const row = (i: number) => m[i]! * x + m[i + 1]! * y + m[i + 2]! * z;
  return [row(0), row(3), row(6)];
}

function closest(colors: readonly Rgb[]): number {
  let least = Infinity;
  for (const vision of Object.values(VISIONS)) {
    colors.forEach((a, i) => {
      for (const b of colors.slice(i + 1)) least = Math.min(least, distance(a, b, vision));
    });
  }
  return least;
}

const { chains, elements, secondary, molecules, residues, polarity, charge, confidence } = palette;
const every: readonly (readonly [string, readonly Rgb[]])[] = [
  ['chains', chains],
  ['elements', [...Object.values(elements), palette.otherElement, palette.ligandCarbon]],
  ['secondary structure', Object.values(secondary)],
  ['kinds of molecule', Object.values(molecules)],
  ['residues', Object.values(residues)],
  ['polarity', Object.values(polarity)],
  ['charge', Object.values(charge)],
  ['confidence', confidence],
  ['interactions', Object.values(palette.interactions)],
  ['density maps', Object.values(palette.density)],
  ...Object.entries(palette.ramps).map(
    ([name, colors]) =>
      [`${name} ramp`, Array.from({ length: 33 }, (_, i) => onRamp(colors, i / 32))] as const,
  ),
];

describe.each(every)('%s', (_name, colors) => {
  it('stand out from the panel', () => {
    for (const color of colors) {
      expect(contrast(color, VIEWPORT_BACKGROUND), color.toString(16)).toBeGreaterThanOrEqual(3);
    }
  });
  it('stand out from white in print', () => {
    for (const color of colors) {
      expect(contrast(palette.onLight(color), 0xffffff), color.toString(16)).toBeGreaterThanOrEqual(
        3,
      );
    }
  });
});

describe('for readers who are colour-blind', () => {
  it.each([
    ['chains', chains, 0.06],
    ['the first four chains', chains.slice(0, 4), 0.1],
    ['common elements', ['H', 'C', 'N', 'O', 'S', 'P'].map((e) => elements[e]!), 0.06],
    ['secondary structure', Object.values(secondary), 0.06],
    ['kinds of molecule', Object.values(molecules), 0.06],
    [
      'amino acids',
      ['aliphatic', 'aromatic', 'polar', 'basic', 'acidic'].map((t) => residues[t as 'polar']),
      0.06,
    ],
    [
      'bases',
      ['adenine', 'cytosine', 'guanine', 'thymine'].map((t) => residues[t as 'adenine']),
      0.06,
    ],
    ['polarity', Object.values(polarity), 0.06],
    ['charge', Object.values(charge), 0.06],
    ['contacts', CONTACT_KINDS.map((kind) => palette.interactions[kind]), 0.06],
    ['density maps', Object.values(palette.density), 0.06],
    ['backbone bonds', BACKBONE_KINDS.map((kind) => palette.interactions[kind]), 0.06],
  ] as const)('%s stay apart on dark and on white', (_name, colors, least) => {
    expect(closest(colors), 'dark').toBeGreaterThanOrEqual(least);
    expect(closest(colors.map(palette.onLight)), 'light').toBeGreaterThanOrEqual(
      least === 0.1 ? 0.06 : least,
    );
  });
});

it('draws the 3D view on the panel’s own colour', async () => {
  const css = await readFile('design-system/heme/tokens.css', 'utf8');
  const panel = /--bg-app:\s*#([0-9a-f]{6})/.exec(css)?.[1];
  expect(parseInt(panel!, 16)).toBe(VIEWPORT_BACKGROUND);
});
