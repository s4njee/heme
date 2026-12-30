import type { CameraView, StructureFormat, Vec3 } from '../engine';

/**
 * A session is the commands that made the scene, and where the camera was (plan D7). It uses only
 * Heme's own types, so that it outlives the engine that drew it.
 */
export interface SavedSession {
  readonly commands: readonly SavedCommand[];
  /** Null if nothing was there to look at. */
  readonly camera: CameraView | null;
  /** Files from the computer that the commands load. */
  readonly files: readonly SavedFile[];
}

export interface SavedCommand {
  /** As a person would type it. */
  readonly text: string;
  /** Where the camera was, for commands that keep that. */
  readonly from?: CameraView;
}

export interface SavedFile {
  readonly name: string;
  /** What the object made from it is called. */
  readonly object: string;
  readonly format: StructureFormat;
  readonly data: Uint8Array<ArrayBuffer>;
}

export class SessionError extends Error {
  override readonly name = 'SessionError';
}

/** Goes up when the format changes. Older ones have to stay readable: see `UPGRADES`. */
const VERSION = 2;

/** What is written. Each version of it is what `UPGRADES` turned the one before into. */
interface Written {
  readonly heme: typeof VERSION;
  /** A text, or one with a camera. */
  readonly commands: readonly (string | readonly [string, readonly number[]])[];
  readonly camera: readonly number[] | null;
  readonly files?: readonly (Omit<SavedFile, 'data'> & { readonly data: string })[];
}

/** From each version to the next, for sessions that were saved by an older Heme. */
const UPGRADES: Readonly<Record<number, (old: object) => object>> = {
  // Lamps and the lens were off to begin with. What was made then goes on looking that way.
  1: (old) => {
    const { commands } = old as { commands?: unknown };
    return Array.isArray(commands) ? { ...old, commands: [...PLAINLY, ...commands] } : old;
  },
};

/** What makes a view without lamps and the lens, whatever is usual where it is opened. */
export const PLAINLY = ['lamp off', 'lens off'] as const;

/** `digits` after the point, where a short text matters more than the last bit. */
export function write({ commands, camera, files }: SavedSession, digits?: number): string {
  const numbers = (view: CameraView) => {
    const all = numbersOf(view);
    return digits === undefined ? all : all.map((one) => Number(one.toFixed(digits)));
  };
  const written: Written = {
    heme: VERSION,
    commands: commands.map(({ text, from }) => (from ? [text, numbers(from)] : text)),
    camera: camera && numbers(camera),
    ...(files.length > 0
      ? { files: files.map((file) => ({ ...file, data: toBase64(file.data) })) }
      : {}),
  };
  return JSON.stringify(written);
}

/** Anyone can write one of these, so nothing in it is taken for granted. */
export function read(text: string): SavedSession {
  let found: unknown;
  try {
    found = JSON.parse(text);
  } catch (cause) {
    throw damaged(cause);
  }
  if (!isRecord(found) || typeof found.heme !== 'number') throw damaged();
  if (found.heme > VERSION) {
    throw new SessionError('This session is from a newer Heme. Reload the page to get that.');
  }
  for (let version = found.heme; version < VERSION; version++) {
    const upgrade = UPGRADES[version];
    if (!upgrade) throw damaged();
    found = upgrade(found as object);
  }
  const { commands, camera, files = [] } = found as Record<string, unknown>;
  if (!Array.isArray(commands) || !Array.isArray(files)) throw damaged();
  return {
    commands: commands.map(readCommand),
    camera: camera == null ? null : viewOf(camera),
    files: files.map(readFile),
  };
}

function readCommand(found: unknown): SavedCommand {
  if (typeof found === 'string') return { text: found };
  if (Array.isArray(found) && typeof found[0] === 'string') {
    return { text: found[0], from: viewOf(found[1]) };
  }
  throw damaged();
}

const FORMATS: ReadonlySet<unknown> = new Set<StructureFormat>([
  'bcif',
  'mmcif',
  'pdb',
  'sdf',
  'mol',
  'mol2',
]);

function readFile(found: unknown): SavedFile {
  if (!isRecord(found)) throw damaged();
  const { name, object, format, data } = found;
  if (typeof name !== 'string' || typeof object !== 'string') throw damaged();
  if (!FORMATS.has(format) || typeof data !== 'string') throw damaged();
  return { name, object, format: format as StructureFormat, data: fromBase64(data) };
}

const numbersOf = ({ position, target, up, radius, clipping }: CameraView): number[] => [
  ...position,
  ...target,
  ...up,
  radius,
  ...(clipping ? [clipping.near, clipping.far] : []),
];

function viewOf(found: unknown): CameraView {
  if (!Array.isArray(found) || (found.length !== 10 && found.length !== 12)) throw damaged();
  if (!found.every((one) => Number.isFinite(one))) throw damaged();
  const numbers = found as number[];
  const triple = (at: number) => numbers.slice(at, at + 3) as unknown as Vec3;
  return {
    position: triple(0),
    target: triple(3),
    up: triple(6),
    radius: numbers[9]!,
    clipping: numbers.length === 12 ? { near: numbers[10]!, far: numbers[11]! } : null,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const damaged = (cause?: unknown) =>
  new SessionError('That isn’t a session that Heme can read. It may be damaged.', { cause });

// ── Packing ──────────────────────────────────────────────────────────────────

/** A `.heme` file: the text, compressed as gzip does. */
export async function toFile(session: SavedSession): Promise<Blob> {
  const packed = await through(new TextEncoder().encode(write(session)), 'gzip', 'pack');
  return new Blob([packed], { type: 'application/octet-stream' });
}

export async function fromFile(data: Uint8Array<ArrayBuffer>): Promise<SavedSession> {
  const isPacked = data[0] === 0x1f && data[1] === 0x8b;
  const text = isPacked ? await through(data, 'gzip', 'unpack') : data;
  return read(new TextDecoder().decode(text));
}

/** More than this can get lost on the way: programs for mail and chat cut long links off. */
export const LONGEST_LINK = 8000;
/** A thousandth of an ångström is less than a pixel, however close the camera is. */
const DIGITS_IN_LINK = 4;
/** What a link unpacks to. More can only be somebody's attempt to fill the memory. */
const MOST_IN_LINK = 2_000_000;

const IN_LINK = /^#s=([\w-]+)$/;

/** `page` with everything in it that rebuilds the scene. Nothing is sent anywhere to make it. */
export async function toLink(session: SavedSession, page: string): Promise<string> {
  const text = new TextEncoder().encode(write(session, DIGITS_IN_LINK));
  const packed = await through(text, 'deflate-raw', 'pack');
  const url = new URL(page);
  url.search = '';
  url.hash = `s=${toBase64(packed).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')}`;
  return url.href;
}

export const hasSession = (url: URL): boolean => url.hash.startsWith('#s=');

export async function fromLink(url: URL): Promise<SavedSession> {
  const packed = IN_LINK.exec(url.hash)?.[1];
  if (!packed) throw brokenLink();
  let text: Uint8Array;
  try {
    const data = fromBase64(packed.replaceAll('-', '+').replaceAll('_', '/'));
    text = await through(data, 'deflate-raw', 'unpack', MOST_IN_LINK);
  } catch (cause) {
    throw brokenLink(cause);
  }
  const session = read(new TextDecoder().decode(text));
  return session;
}

const brokenLink = (cause?: unknown) =>
  new SessionError('The link isn’t complete, so Heme can’t rebuild the view. Copy all of it.', {
    cause,
  });

async function through(
  data: Uint8Array<ArrayBuffer>,
  format: CompressionFormat,
  way: 'pack' | 'unpack',
  most = Infinity,
): Promise<Uint8Array<ArrayBuffer>> {
  const change = way === 'pack' ? new CompressionStream(format) : new DecompressionStream(format);
  const reader = new Blob([data]).stream().pipeThrough(change).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      length += value.length;
      if (length > most) throw new Error('Too much data.');
    }
  } catch (cause) {
    void reader.cancel().catch(() => {});
    throw way === 'pack' ? cause : damaged(cause);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

function toBase64(data: Uint8Array): string {
  let text = '';
  // Functions take only so many arguments.
  for (let i = 0; i < data.length; i += 0x8000) {
    text += String.fromCharCode(...data.subarray(i, i + 0x8000));
  }
  return btoa(text);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  try {
    return Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0));
  } catch (cause) {
    throw damaged(cause);
  }
}
