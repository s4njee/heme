import type { Lens } from './lens';
import type { Flow } from './flow';
import type { Mist } from './mist';

/**
 * What the renderer can draw, as plain arrays. It knows nothing about molecules, nor about where
 * the arrays come from.
 */

export type Kind = 'spheres' | 'cylinders' | 'mesh' | 'lines' | 'points' | 'text';

/** An array that is sent to the graphics card again only when `version` changes. */
export interface Column<T extends ArrayBufferView = ArrayBufferView> {
  readonly version: number;
  /** Called only when it has to be sent, because making it can take time. */
  read(): T;
}

/** What one colour, size or mark belongs to. A group is an atom, a bond or a residue. */
export type Per = 'all' | 'instance' | 'group' | 'groupInstance' | 'vertex' | 'vertexInstance';

export interface Atlas {
  /** The same array means the same letters, though there may be more of them. */
  readonly pixels: Uint8Array;
  readonly width: number;
  /** Only as many rows as are in use. */
  readonly height: number;
  /** What coordinates of letters count in: all rows, whether they are in use or not. */
  readonly fullHeight: number;
}

/** How many numbers each kind has for one of its elements, and in which order. */
export const WORDS = {
  /** x, y, z, group */
  spheres: 4,
  /** x, y, z of both ends, group, thickness, caps (1 end, 2 start, 3 both), how to mix colours */
  cylinders: 10,
  /** For each corner: x, y, z, group, and its normal in two 16-bit parts */
  mesh: 5,
  /** x, y, z of both ends, group */
  lines: 7,
  /** x, y, z, group */
  points: 4,
  /** For each corner: x, y, z, where on the page (2), how far forward, group, where in the atlas (2) */
  text: 9,
} as const satisfies Record<Kind, number>;

/** Everything about a drawable that fits in a few numbers. */
export interface Finish {
  readonly color: readonly [number, number, number];
  readonly alpha: number;
  readonly roughness: number;
  /** Where the front is cut away, show a flat cut instead of the inside. */
  readonly solid: boolean;
  /** Whether a mesh can be seen from behind. If not, an open one shows what lies beyond. */
  readonly twoSided: boolean;
  /** Drawn in its own colour, as lines and texts are. */
  readonly unlit: boolean;
  /** Light falls in steps, as in a comic. */
  readonly cel: boolean;
  /** Inside, where the front is cut away, and how much of it shows. */
  readonly interior: readonly [number, number, number, number];
  readonly size: number;
  readonly sizeFactor: number;
  /** Whether lines and points get smaller with distance. */
  readonly shrinks: boolean;
  readonly round: boolean;
  readonly flat: boolean;
  readonly flipped: boolean;
  /** For texts. */
  readonly border: readonly [number, number, number, number];
  readonly board: readonly [number, number, number, number];
  readonly offset: readonly [number, number, number];
}

export interface Drawable {
  readonly kind: Kind;
  readonly visible: boolean;
  readonly pickable: boolean;
  /** How many spheres, cylinders, lines or points, or how many indices for a mesh or text. */
  readonly count: number;
  readonly vertices: number;
  readonly instances: number;
  readonly groups: number;
  readonly shape: Column<Float32Array>;
  /** For meshes and texts: three corners for each triangle. */
  readonly indices: Column<Uint32Array> | null;
  /** A matrix for each instance, by columns. */
  readonly places: Column<Float32Array>;
  readonly colorPer: Per;
  /** Red, green and blue in the lowest bytes. */
  readonly colors: Column<Uint32Array> | null;
  /** Two colours for each group, one for either end. */
  readonly twoColors: boolean;
  readonly sizePer: Per;
  readonly sizes: Column<Float32Array> | null;
  /** 1 for what is under the pointer and 2 for what is selected; 3 is both. */
  readonly marks: Column<Uint8Array> | null;
  /** For everything at once, if there is no array. */
  readonly mark: number;
  /** From 0 for opaque to 255 for invisible, on top of `finish.alpha`. */
  readonly clearness: Column<Uint8Array> | null;
  /** Of what can be seen through, how clear the least clear is, from 0 to 1. 1 if nothing can. */
  readonly leastClear: number;
  /** Above 0 for what is a lamp itself. It shines, and light goes through it. */
  readonly glow: Column<Uint8Array> | null;
  /** The corners of one triangle can belong to different groups. */
  readonly mixedGroups: boolean;
  readonly atlas: Atlas | null;
  readonly atlasVersion: number;
  readonly finish: Finish;
}

/** Where the picture is taken from. Matrices are by columns, with depth from -1 to 1 as in WebGL. */
export interface Eye {
  readonly view: ArrayLike<number>;
  readonly projection: ArrayLike<number>;
  readonly orthographic: boolean;
  readonly near: number;
  readonly far: number;
  readonly fogNear: number;
  readonly fogFar: number;
  /** Without one, everything is sharp. */
  readonly lens?: Lens | null;
}

export type Rgb = readonly [number, number, number];

/** Looks that change the whole picture. Their numbers in the shaders are their places here. */
export const ARTS = ['none', 'neon', 'painting', 'glass'] as const;
export type Art = (typeof ARTS)[number];

/** The shaders have room for this many. */
export const MOST_LAMPS = 8;

/** Lights within the scene. */
export interface Lamps {
  /** Leaves more of the other light. */
  readonly gentle: boolean;
  readonly places: readonly (readonly [x: number, y: number, z: number])[];
  /** How brightly each of them shines, if not all do fully, from 0 to 1. */
  readonly shares?: readonly number[];
  readonly color: Rgb;
  readonly strength: number;
}

export interface Style {
  readonly background: Rgb;
  readonly ambient: number;
  readonly direct: number;
  /** Towards the light, seen from the camera. */
  readonly light: Rgb;
  readonly fog: boolean;
  readonly celSteps: number;
  readonly occlusion: {
    readonly radius: number;
    readonly strength: number;
    /** What can be seen through takes part once some of it is less clear than this. */
    readonly clearest: number;
  } | null;
  readonly art: Art;
  readonly lamps: Lamps | null;
  readonly mists: readonly Mist[];
  /** Lines that shine, how far their sparks are, from 0 to 1, and whether those are moving. */
  readonly flow: { readonly lines: Flow; readonly round: number; readonly moving: boolean } | null;
  readonly shadows: { readonly steps: number; readonly distance: number } | null;
  /** The threshold is how many pixels deep a step must be to get a line. */
  readonly outline: { readonly color: Rgb; readonly threshold: number } | null;
  readonly marks: {
    readonly pointed: { readonly tint: Rgb; readonly edge: Rgb; readonly strength: number };
    readonly selected: { readonly tint: Rgb; readonly edge: Rgb; readonly strength: number };
    /** How much of a line shows around what is behind something else. */
    readonly hidden: number;
  } | null;
}
