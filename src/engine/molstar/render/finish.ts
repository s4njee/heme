import { OutlineParams } from 'molstar/lib/mol-canvas3d/passes/outline';
import { ShadowParams } from 'molstar/lib/mol-canvas3d/passes/shadow';
import { SsaoParams } from 'molstar/lib/mol-canvas3d/passes/ssao';
import type { RendererProps } from 'molstar/lib/mol-gl/renderer';
import { Color } from 'molstar/lib/mol-util/color';
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition';
import { isLight } from '../../color';
import type { Look, Representation, Rgb, ViewOptions } from '../../types';

type Shading = Pick<
  ViewOptions,
  'look' | 'shadows' | 'occlusion' | 'ambient' | 'direct' | 'specular' | 'shininess' | 'background'
>;

/** What the whole view decides about how each object is drawn. */
export interface Finish {
  readonly look: Look;
  /** 1 is matte, and 0 a mirror. */
  readonly roughness: number;
  /** The background, which is also what is between the lines of a drawing. */
  readonly paper: Rgb;
}

const OFF = { name: 'off' as const, params: {} };
const SHADOWS = {
  name: 'on' as const,
  // Steps are shorter than an ångström. With any tolerance, everything would be in its own shadow.
  params: { ...PD.getDefaultValues(ShadowParams), steps: 24, maxDistance: 14, tolerance: 0 },
};
const OCCLUSION = { name: 'on' as const, params: PD.getDefaultValues(SsaoParams) };

const [BLACK, WHITE] = [0x000000, 0xffffff];
/** In a comic, light falls in this many steps. */
const SHADES = 3;

export const DEFAULT_SHADING = {
  look: 'normal',
  shadows: false,
  occlusion: true,
  ambient: 0.4,
  direct: 0.6,
  specular: 0,
  shininess: 50,
} as const satisfies Omit<Shading, 'background'>;

/** Warm, like a bulb. */
export const DEFAULT_LAMP = { lamp: 'auto', lampColor: 0xffb469, lampBrightness: 1 } as const;

export const DEFAULT_LENS = { lens: 'auto', lensBlur: 1 } as const;

/** Mol* can't draw either of them, so there they are off until someone asks. */
export const UNLIT = { lamp: '', lens: '' } as const;

export const DEFAULT_FIELD = { field: '', fieldSpeed: 1 } as const;

export const DEFAULT_HOLLOWS = { hollows: '', hollowWidth: 28 } as const;

export function finishOf({ look, specular, shininess, background }: Shading): Finish {
  // How wide a bright spot is, going from the exponent that PyMOL has to what Mol* asks for.
  const sharpest = Math.sqrt(2 / (shininess + 2));
  return { look, roughness: 1 - specular * (1 - sharpest), paper: background };
}

export const isSameFinish = (a: Finish, b: Finish): boolean =>
  a.look === b.look && a.roughness === b.roughness && (a.look !== 'lines' || a.paper === b.paper);

/** What Mol*'s renderer needs to know. Each object has the rest. */
export function lightingOf({ ambient, direct }: Shading, before: RendererProps) {
  return {
    ambientIntensity: ambient,
    light: before.light.map((light) => ({ ...light, intensity: direct })),
    celSteps: SHADES,
  };
}

export function effectsOf({ look, shadows, occlusion, background }: Shading) {
  // A drawing in lines has nothing to shade.
  const shaded = look !== 'lines';
  return {
    shadow: shadows && shaded ? SHADOWS : OFF,
    occlusion: occlusion && shaded ? OCCLUSION : OFF,
    outline: look === 'normal' ? OFF : outlines(look === 'lines' ? inkOn(background) : BLACK),
  };
}

const outlines = (color: Rgb) => ({
  name: 'on' as const,
  params: { ...PD.getDefaultValues(OutlineParams), color: Color(color) },
});

const inkOn = (paper: Rgb) => (isLight(paper) ? BLACK : WHITE);

/** These have no inside, so they are the lines themselves. */
const LINES: ReadonlySet<Representation> = new Set(['lines', 'mesh', 'dots']);

/** One colour for all of a representation, or null for those of its atoms. */
export function colorIn({ look, paper }: Finish, representation: Representation): Rgb | null {
  if (look !== 'lines') return null;
  return LINES.has(representation) ? inkOn(paper) : paper;
}

/** For Mol*'s representations. Those that have no use for one of these leave it alone. */
export const surfaceOf = ({ look, roughness }: Finish) => ({
  material: { metalness: 0, roughness, bumpiness: 0 },
  ignoreLight: look === 'lines',
  celShaded: look === 'comic',
});
