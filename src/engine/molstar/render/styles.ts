import type { DrawingOptions, Representation, Rgb } from '../../types';
import { colorIn, type Finish, surfaceOf } from './finish';
import { labelLook } from './label-look';

/** How to draw something with Mol*'s representations, or with one of Heme's own. */
export interface Style {
  readonly type: string;
  readonly typeParams: object;
  /** What gives each atom its size, if not the type's usual. `uniform` is 1 for all. */
  readonly size?: string;
  /** For all of it, instead of the colours of the atoms. */
  readonly color?: Rgb;
}

const CARTOON_BASES = {
  rings: [
    'nucleotide-ring',
    'nucleotide-atomic-ring-fill',
    'nucleotide-atomic-bond',
    'nucleotide-atomic-element',
  ],
  blocks: ['nucleotide-block'],
} as const;

export function styleOf(
  representation: Representation,
  options: DrawingOptions,
  light: boolean,
  finish: Finish,
): Style {
  const style = shapeOf(representation, options, light);
  if (representation === 'labels') return style;
  const color = colorIn(finish, representation);
  return {
    ...style,
    typeParams: { ...style.typeParams, ...surfaceOf(finish) },
    ...(color === null ? {} : { color }),
  };
}

function shapeOf(representation: Representation, options: DrawingOptions, light: boolean): Style {
  switch (representation) {
    case 'cartoon':
      return cartoon(options);
    case 'ribbon':
      return { type: 'backbone', typeParams: { sizeFactor: 0.25 } };
    case 'sticks':
      return {
        type: 'ball-and-stick',
        typeParams: {
          sizeFactor: options.stickRadius,
          sizeAspectRatio: 1,
          alpha: 1 - options.stickTransparency,
          ...bonds(options, 'symmetric'),
        },
        size: 'uniform',
      };
    case 'ball_and_stick':
      return {
        type: 'ball-and-stick',
        typeParams: {
          sizeFactor: 0.22,
          sizeAspectRatio: 0.45,
          alpha: 1 - options.stickTransparency,
          ...bonds(options, 'symmetric'),
        },
      };
    case 'lines':
      return {
        type: 'line',
        typeParams: { sizeFactor: options.lineWidth, ...bonds(options, 'offset') },
      };
    case 'spheres':
      return {
        type: 'spacefill',
        typeParams: { sizeFactor: options.sphereScale, alpha: 1 - options.sphereTransparency },
      };
    case 'nb_spheres':
      return {
        type: 'spacefill',
        typeParams: { sizeFactor: options.smallSphereScale, alpha: 1 - options.sphereTransparency },
        size: 'uniform',
      };
    case 'surface':
      return {
        type: 'heme-surface',
        typeParams: {
          ...surface(options),
          alpha: 1 - options.surfaceTransparency,
          doubleSided: options.twoSided,
        },
      };
    case 'mesh':
      return { type: 'heme-mesh', typeParams: { ...surface(options), sizeFactor: 1 } };
    case 'dots':
      return {
        type: 'heme-dots',
        typeParams: { ...surface(options), sizeFactor: 2, pointStyle: 'circle' },
      };
    case 'labels': {
      const { text, ...look } = labelLook(options, light);
      return {
        type: 'heme-labels',
        typeParams: { fontQuality: 4, scale: options.labelScale, ...look },
        color: text,
      };
    }
  }
}

function cartoon(options: DrawingOptions): Style {
  const alpha = 1 - options.cartoonTransparency;
  const doubleSided = options.twoSided;
  switch (options.cartoonStyle) {
    case 'tube':
      return {
        type: 'putty',
        typeParams: { sizeFactor: options.tubeRadius, alpha, doubleSided },
        size: 'uniform',
      };
    case 'putty':
      return {
        type: 'putty',
        typeParams: { sizeFactor: 1, alpha, doubleSided },
        size: 'heme-putty',
      };
    case 'automatic':
      return {
        type: 'cartoon',
        typeParams: {
          sizeFactor: 0.2,
          alpha,
          doubleSided,
          visuals: ['polymer-trace', 'polymer-gap', ...CARTOON_BASES[options.bases]],
          tubularHelices: options.helices === 'cylinders',
          helixProfile: options.helices === 'fancy' ? 'square' : 'elliptical',
        },
      };
  }
}

function bonds({ bondOrders }: DrawingOptions, multipleBonds: 'symmetric' | 'offset') {
  return { multipleBonds: bondOrders ? multipleBonds : 'off', aromaticBonds: bondOrders };
}

function surface({ surfaceShape, solventRadius, hydrogens, alternate }: DrawingOptions) {
  return { shape: surfaceShape, probe: solventRadius, hydrogens, alternate };
}
