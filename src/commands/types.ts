import type { FileShelf } from '../data/files';
import type { CameraView, CapturedImage, Engine, Rgb, Snapshot } from '../engine';
import type { MovieEncoder, MovieFormat } from '../media/encoder';
import type { SavedSession } from '../session/format';
import type { Player } from '../state/player';
import type { CarbonCommand } from './schemes';

/** Arguments are kept as text, so a command from a button and a typed one are the same thing. */
export interface CommandArgs extends Record<CarbonCommand, { selection?: string }> {
  fetch: { code: string; name?: string };
  load: { filename: string; object?: string };
  delete: { name: string };
  create: { name: string; selection?: string; source_state?: string };
  extract: { name: string; selection?: string; source_state?: string };
  remove: { selection: string };
  set_name: { old_name: string; new_name: string };
  group: { name: string; members: string };
  ungroup: { members: string };
  order: { names: string; sort?: string; location?: string };
  enable: { name?: string };
  disable: { name?: string };
  show: { representation: string; selection?: string };
  hide: { representation?: string; selection?: string };
  as: { representation: string; selection?: string };
  cartoon: { type: string; object?: string };
  preset: { name: string; object?: string };
  label: { selection?: string; expression?: string };
  color: { color: string; selection?: string };
  'util.cbc': { selection?: string };
  'util.cnc': { selection?: string };
  'util.cbss': {
    selection?: string;
    helix_color?: string;
    sheet_color?: string;
    loop_color?: string;
  };
  'util.chainbow': { selection?: string };
  spectrum: {
    expression?: string;
    palette?: string;
    selection?: string;
    minimum?: string;
    maximum?: string;
    byres?: string;
  };
  set_color: { name: string; rgb: string };
  set: { name: string; value?: string; selection?: string };
  get: { name: string; selection?: string };
  undo: { steps?: string };
  redo: { steps?: string };
  run: { filename: string; on_error?: string };
  distance: {
    name: string;
    selection1?: string;
    selection2?: string;
    cutoff?: string;
    mode?: string;
    label?: string;
  };
  angle: {
    name: string;
    selection1: string;
    selection2: string;
    selection3?: string;
    mode?: string;
  };
  dihedral: {
    name: string;
    selection1: string;
    selection2: string;
    selection3: string;
    selection4?: string;
    mode?: string;
  };
  align: { mobile: string; target: string; cutoff?: string; cycles?: string };
  super: { mobile: string; target: string };
  pair_fit: { mobile: string; target: string; more?: string };
  morph: { name: string; start: string; end: string; states?: string };
  intra_fit: { selection: string; state?: string };
  rmsf: { selection?: string };
  rms: { mobile: string; target: string };
  rms_cur: { mobile: string; target: string };
  scene: { key?: string; action?: string; new_key?: string };
  scene_order: { names: string; sort?: string; location?: string };
  view: { key: string; action?: string };
  get_view: Record<never, string>;
  set_view: { view: string };
  dss: { object?: string };
  h_add: { selection?: string };
  symexp: { prefix: string; object: string; selection: string; cutoff: string };
  split_states: { object: string; first?: string; last?: string; prefix?: string };
  iterate: { selection: string; expression: string };
  get_extent: { selection?: string };
  interactions: { selection1: string; selection2?: string; types?: string; name?: string };
  backbone_bonds: { selection?: string; name?: string };
  show_interactions: { types?: string; name?: string };
  hide_interactions: { types?: string; name?: string };
  density: {
    selection?: string;
    level?: string;
    radius?: string;
    style?: string;
    name?: string;
  };
  isolevel: { name: string; level: string };
  contour: { style: string; radius?: string; name?: string };
  focus: { selection: string };
  interface: { selection1: string; selection2: string };
  unfocus: Record<never, string>;
  get_area: { selection?: string };
  disulfides: { selection?: string };
  ramachandran: { selection?: string };
  composition: { selection?: string };
  save_table: { table: string; filename: string; selection?: string };
  ray: { width?: string; height?: string };
  draw: { width?: string; height?: string };
  save: { filename: string; selection?: string };
  select: { name: string; selection?: string };
  deselect: Record<never, string>;
  zoom: { selection?: string; buffer?: string };
  center: { selection?: string };
  orient: { selection?: string };
  reset: Record<never, string>;
  turn: { axis: string; angle: string };
  move: { axis: string; distance: string };
  clip: { mode: string; distance: string; selection?: string };
  rock: { switch?: string };
  spin: { switch?: string };
  mplay: { object?: string };
  mstop: { object?: string };
  bg_color: { color?: string };
  png: {
    filename: string;
    width?: string;
    height?: string;
    background?: string;
    legend?: string;
    dpi?: string;
    ray?: string;
  };
  count_atoms: { selection?: string };
  copy_image: { width?: string; height?: string; background?: string };
  lighting: { name: string };
  lamp: { selection?: string };
  look: { name: string };
  lens: { selection?: string };
  field: { selection?: string };
  hollows: { selection?: string };
  movie: {
    filename: string;
    kind?: string;
    seconds?: string;
    width?: string;
    height?: string;
    fps?: string;
  };
  caption: Record<never, string>;
  cite: { object?: string };
  share: Record<never, string>;
  reinitialize: Record<never, string>;
  help: { command?: string };
  learn: { topic?: string; item?: string };
  level: { name: string; object?: string };
  tour: { name?: string };
  lesson: { title?: string };
  narrate: { key: string; title?: string; text?: string };
  question: { key: string; kind: string; prompt?: string };
  rotamers: { residue: string };
  mutate: { selection: string; residue: string; rotamer?: string };
}

export type CommandName = keyof CommandArgs;
export type Command = { [K in CommandName]: { name: K; args: CommandArgs[K] } }[CommandName];

export interface CommandContext {
  /** Resolves once the 3D view is running. */
  engine(): Promise<Engine>;
  /** Files that were opened, for `load`. */
  readonly files: Pick<FileShelf, 'get' | 'script'>;
  /** Say what a slow command is doing. */
  progress(text: string): void;
  /** The background that Heme starts with. */
  readonly background: Rgb;
  /** Colours that `set_color` named. */
  readonly colors: Map<string, Rgb>;
  /**
   * Hand a picture to the person using Heme, with its legends drawn on it if there are any. `dpi`
   * says how large it is in print.
   */
  save(
    filename: string,
    picture: CapturedImage,
    dpi?: number,
  ): Promise<{ width: number; height: number }>;
  /** Put a picture on the clipboard, once it is there: browsers want to be asked at once. */
  copyPicture(picture: Promise<CapturedImage>): Promise<{ width: number; height: number }>;
  /** Put a text on the clipboard. Returns whether the browser let it. */
  copyText(text: string): Promise<boolean>;
  /** Make a picture small enough to keep, as a URL that holds all of it. */
  thumbnail(picture: CapturedImage): Promise<string>;
  /** Hand over a file. */
  download(filename: string, content: string | Blob): void;
  /** The address of the page, for links to it. */
  page(): string;
  createEncoder(
    format: MovieFormat,
    size: { width: number; height: number; frameRate: number },
  ): Promise<MovieEncoder>;
  /** What `scene` and `view` have stored. */
  readonly scenes: Map<string, StoredScene>;
  readonly views: Map<string, CameraView>;
  readonly notes: Notes;
  /** The commands so far, and ways to run more. */
  readonly session: Session;
  /** Goes through the states of objects. */
  readonly player: Pick<Player, 'play' | 'stop'>;
  /** An entry was downloaded and drawn. */
  opened(entry: { code: string; title: string }): void;
  /** Open the Learn panel at a topic, and at something inside it (Epic 13). */
  teach(topic: string, item: string): void;
}

export interface StoredScene {
  readonly snapshot: Snapshot;
  /** A small picture of it as a URL, or empty. */
  readonly picture: string;
  /** What to read at this step of a tour, where someone wrote it (E13-S7). */
  readonly note?: SceneNote;
}

/** Narration on a scene, and what to ask there. */
export interface SceneNote {
  readonly title: string;
  readonly text: string;
  readonly question?: {
    /** `text` is written; `select` is answered by clicking a residue. */
    readonly kind: 'text' | 'select';
    readonly prompt: string;
  };
}

/** A command that succeeded, with where the camera was if it kept that. */
export interface Recorded {
  readonly command: Command;
  readonly from?: CameraView;
}

/** What some commands leave for later ones. */
export interface Notes {
  /** How `ray` or `draw` asked for the next picture. */
  picture: PictureOptions | null;
  /** The scene that was stored or shown last. */
  scene: string | null;
  /** Stops the movie that is being made. */
  filming: AbortController | null;
  /** What the narrated scenes are called together (E13-S13). */
  lesson: string;
}

export interface PictureOptions {
  readonly width?: number;
  readonly height?: number;
  readonly shadows: boolean;
}

export interface ScriptOptions {
  /** Go on after a mistake, rather than stop there. */
  readonly keepGoing: boolean;
}

export interface Session {
  undo(steps: number): Promise<string>;
  redo(steps: number): Promise<string>;
  /** Run the commands in `text` as part of the one that is running. Returns how it went. */
  run(text: string, options: ScriptOptions): Promise<string>;
  commands(): readonly Command[];
  /** Everything that is needed to rebuild the scene. */
  take(): Promise<SavedSession>;
  /** Make everything as it was when Heme started. */
  reset(): Promise<void>;
}

/** What a parameter stands for, so that Tab can complete it. */
export type ParamKind =
  | 'selection'
  | 'representation'
  | 'color'
  | 'object'
  /** An object, group, selection, measurement, set of interactions or density map. */
  | 'name'
  /** A set of interactions. */
  | 'interactions'
  | 'density'
  | 'setting'
  /** Of the setting that comes before it. */
  | 'value'
  | 'command'
  | 'file'
  | 'script'
  | 'scene'
  | readonly string[];

export interface Param<K extends CommandName = CommandName> {
  readonly name: string & KeysOf<CommandArgs[K]>;
  readonly required?: boolean;
  /** The last one can have commas in it. */
  readonly rest?: boolean;
  /** Only where the name doesn't say it (complete.ts). */
  readonly kind?: ParamKind;
}

export type Registry = { readonly [K in CommandName]: CommandSpec<K> };

export interface CommandSpec<K extends CommandName> {
  readonly name: K;
  readonly summary: string;
  readonly example: string;
  /** In positional order. */
  readonly params: readonly Param<K>[];
  /**
   * Leaves the scene as it is: it only says something or has an effect elsewhere. It isn't repeated
   * when the scene is rebuilt, and can't be undone.
   */
  readonly once?: boolean;
  /** Returns text for the log, if there is something to say. */
  run(context: CommandContext, args: CommandArgs[K]): Promise<string | void>;
}

type KeysOf<T> = T extends unknown ? keyof T : never;

export class CommandError extends Error {
  override readonly name = 'CommandError';
}
