import type { MoleculePalette, Rgb } from '../../engine';

/**
 * Colours for molecules on the near-black panel, and for light backgrounds.
 *
 * tests/unit/molecule-colors.test.ts holds them to two rules. Each reaches at least 3:1 against
 * its background, which conventional colours such as nitrogen's deep blue don't on black. And the
 * colours of one scheme stay apart for readers with any of the three kinds of colour blindness.
 * The interface's red accent isn't used here.
 */

/** Must equal `--bg-app` in design-system/heme/tokens.css, so the 3D view has no visible edge. */
export const VIEWPORT_BACKGROUND: Rgb = 0x0c0909;

/** For dark backgrounds and, on the right, for light ones. The first few are furthest apart. */
const CHAINS: readonly (readonly [dark: Rgb, light: Rgb])[] = [
  [0x6ca5ee, 0x4d75aa], // blue
  [0xeaa921, 0xb68e1f], // orange
  [0x45dead, 0x0ca59d], // green
  [0xbf819f, 0xab495f], // rose
  [0xf2e647, 0x947409], // yellow
  [0x6083dd, 0x8962e5], // indigo
  [0xe47a48, 0xdd6c75], // vermilion
  [0xb1b3d6, 0x9e83e9], // lavender
  [0x96d774, 0x3b975c], // leaf
  [0xbba897, 0x7789be], // sand
];
const [BLUE, ORANGE, GREEN, ROSE, YELLOW, INDIGO, VERMILION, , LEAF, SAND] = CHAINS.map(
  ([dark]) => dark,
) as [Rgb, Rgb, Rgb, Rgb, Rgb, Rgb, Rgb, Rgb, Rgb, Rgb];

const NEUTRAL: Rgb = 0xaeaeb0;
/** Like the chains' green, but further from the neutral. */
const POLAR: Rgb = 0x4bdfac;
const PARTLY_POSITIVE: Rgb = 0xb9c6ff;
/** The middle of ramps that go two ways. */
const MIDDLE: Rgb = 0xf0eeee;
/** Charges, as every textbook has them. */
const POSITIVE: Rgb = 0x6f8dff;
const NEGATIVE: Rgb = 0xff5a4f;

const ELEMENTS: Readonly<Record<string, Rgb>> = {
  H: 0xe6e6e6,
  D: 0xe6e6e6,
  C: 0xb8b4b4,
  N: 0x6f8dff,
  O: 0xff5a4f,
  S: 0xf2d13c,
  P: 0xff9b3d,
  SE: 0xffb13d,
  F: 0x9ee06a,
  CL: 0x4fd64f,
  BR: 0xc8653f,
  I: 0xb768d8,
  NA: 0xb08cff,
  K: 0xa477e0,
  MG: 0x7fe04a,
  CA: 0x5fe06a,
  MN: 0xa98fd6,
  FE: 0xf08a4b,
  CO: 0xf0909f,
  NI: 0x5fd07a,
  CU: 0xd8905a,
  ZN: 0x8f93c9,
};

/** Those that darkening alone would make too alike. */
const ON_LIGHT: ReadonlyMap<Rgb, Rgb> = new Map([
  ...CHAINS,
  [ELEMENTS.H!, 0x949394],
  [ELEMENTS.C!, 0x4a4646],
  [ELEMENTS.N!, 0x3555e0],
  [ELEMENTS.O!, 0xc32427],
  [ELEMENTS.S!, 0xaf9115],
  [ELEMENTS.P!, 0xc25f03],
  [NEUTRAL, 0x8c847c],
  [POLAR, 0x0ea3aa],
  [PARTLY_POSITIVE, 0x8390d2],
  [0xe0dada, 0x5c5656],
  // Density: darkened alone, it would come too close to the green of what is missing.
  [0xa8dcff, 0x3f62b8],
]);

const RAINBOW: readonly Rgb[] = [0x5c7cff, 0x35b8f0, 0x3fd68c, 0xf0e13c, 0xf08a2c, 0xf2574b];

export const MOLECULE_PALETTE: MoleculePalette = {
  chains: CHAINS.map(([dark]) => dark),
  elements: ELEMENTS,
  otherElement: 0xf07ad0,
  ligandCarbon: 0xe0dada,
  secondary: { helix: ORANGE, strand: BLUE, loop: NEUTRAL },
  molecules: {
    protein: BLUE,
    dna: ORANGE,
    rna: YELLOW,
    carbohydrate: LEAF,
    ligand: ROSE,
    ion: VERMILION,
    water: INDIGO,
  },
  residues: {
    aliphatic: NEUTRAL,
    aromatic: ORANGE,
    polar: POLAR,
    basic: POSITIVE,
    acidic: NEGATIVE,
    adenine: LEAF,
    cytosine: BLUE,
    guanine: YELLOW,
    thymine: VERMILION,
  },
  polarity: { nonpolar: ORANGE, polar: POLAR, charged: INDIGO },
  charge: { positive: POSITIVE, partial: PARTLY_POSITIVE, neutral: NEUTRAL, negative: NEGATIVE },
  interactions: {
    hbond: YELLOW,
    salt_bridge: VERMILION,
    pi_stacking: GREEN,
    cation_pi: BLUE,
    // There are many of them, and each means little.
    hydrophobic: SAND,
    metal: ROSE,
    halogen: LEAF,
    // Like the helices and strands that they hold together.
    helix_bond: ORANGE,
    turn_bond: GREEN,
    // As metals, but no other is as far from the three around it.
    pi_bond: ROSE,
    ladder_bond: BLUE,
  },
  // As crystallographers draw them: blue, but paler than the first chain, green and red.
  density: { map: 0xa8dcff, missing: GREEN, surplus: NEGATIVE },
  confidence: [0xff7d45, 0xffdb13, 0x65cbf3, 0x0053d6],
  ramps: {
    rainbow: RAINBOW,
    rainbow_rev: RAINBOW.toReversed(),
    // Without their darkest parts, which would vanish on black.
    viridis: [0x31688e, 0x21918c, 0x35b779, 0x90d743, 0xfde725],
    magma: [0xb73779, 0xe75263, 0xfc8961, 0xfec488, 0xfcfdbf],
    b_factor: [0x5b8def, MIDDLE, 0xf0703c],
    hydrophobicity: [0x5b9bf0, MIDDLE, 0xe69f00],
    occupancy: [0xf0703c, 0xf2c14e, 0xd9d5d5],
    electrostatic: [NEGATIVE, MIDDLE, POSITIVE],
    // From narrow to wide: like embers, then like deep water.
    hollows: [0xffa04a, 0xb06cff, 0x4fd8ff],
  },
  onLight: (color) => ON_LIGHT.get(color) ?? darken(color),
};

/** As bright as a colour can be with a contrast of 3:1 against white. */
const BRIGHTEST = 0.298;

/** The same hue, dark enough to stand out on white. */
function darken(color: Rgb): Rgb {
  const channels = [16, 8, 0].map((shift) => toLinear(((color >> shift) & 255) / 255));
  const [r, g, b] = channels as [number, number, number];
  const brightness = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (brightness <= BRIGHTEST) return color;
  return channels.reduce(
    (sum, c) => sum * 256 + Math.round(255 * toGamma((c * BRIGHTEST) / brightness)),
    0,
  );
}

function toLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function toGamma(c: number): number {
  return c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
}

/** As dark as text can be with a contrast of 4:1 against the panel. */
const DARKEST = 0.165;
const legible = new Map<Rgb, string>();

/** The same hue for text on the panel, lighter if it would be hard to read there. */
export function readable(color: Rgb): string {
  let text = legible.get(color);
  if (text === undefined) {
    const channels = [16, 8, 0].map((shift) => toLinear(((color >> shift) & 255) / 255));
    const [r, g, b] = channels as [number, number, number];
    const brightness = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    // Mixing with white leaves the hue alone.
    const white = Math.max(0, (DARKEST - brightness) / (1 - brightness));
    const mixed = channels.map((c) => Math.round(255 * toGamma(c + (1 - c) * white)));
    legible.set(color, (text = `rgb(${mixed.join(' ')})`));
  }
  return text;
}
