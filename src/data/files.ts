import type { StructureFormat, StructureSource } from '../engine';
import { objectName } from '../selection/names';

const FORMATS: Readonly<Record<string, StructureFormat>> = {
  pdb: 'pdb',
  ent: 'pdb',
  cif: 'mmcif',
  mmcif: 'mmcif',
  bcif: 'bcif',
  sdf: 'sdf',
  sd: 'sdf',
  mol: 'mol',
  mol2: 'mol2',
};

/** For the `accept` attribute of a file picker. */
export const FILE_TYPES = [
  ...Object.keys(FORMATS).map((extension) => `.${extension}`),
  '.gz',
  '.pml',
  '.heme',
];

export const isScript = (name: string): boolean => /\.pml$/i.test(name);
export const isSession = (name: string): boolean => /\.heme$/i.test(name);

const KNOWN =
  'PDB, mmCIF, BinaryCIF, SDF, MOL and MOL2 files, also compressed with gzip, PyMOL’s .pml scripts, and .heme sessions';

export class FileError extends Error {
  override readonly name = 'FileError';
}

/** `1abc.pdb.gz` is `1abc` in the `pdb` format; null when Heme can't open such files. */
export function describeFile(name: string): { base: string; format: StructureFormat } | null {
  const [, base, extension] = /^(.*?)\.([^.]+)$/.exec(name.replace(/\.gz$/i, '')) ?? [];
  const format = FORMATS[extension?.toLowerCase() ?? ''];
  return base && format ? { base, format } : null;
}

export interface OpenedFile extends StructureSource {
  /** What the `load` command calls the file. Unique among the opened files. */
  readonly name: string;
  /** What to call the object made from it, so that it doesn't replace another one. */
  readonly object: string;
}

/**
 * The files that people have opened. A web page can't read files by path, so the `load` command
 * finds them here by name. Nothing leaves the computer.
 */
export class FileShelf {
  private readonly files = new Map<string, OpenedFile>();
  private readonly scripts = new Map<string, string>();

  /** `objects` are the names already in use. */
  async add(file: File, objects: readonly string[]): Promise<OpenedFile> {
    const kind = describeFile(file.name);
    if (!kind) throw new FileError(`Heme can’t open “${file.name}”. It reads ${KNOWN}.`);
    let data: Uint8Array<ArrayBuffer>;
    try {
      data = await unzip(new Uint8Array(await file.arrayBuffer()));
    } catch (cause) {
      throw new FileError(`“${file.name}” couldn’t be read. The file may be damaged.`, { cause });
    }
    // These would end the argument when the command is typed again.
    const name = file.name.replace(/["',;#]/g, '_');
    return this.keep(name, { data, format: kind.format }, (free) => this.freeName(free, objects));
  }

  /** A file that was saved in a session. The object that is made from it keeps its name. */
  restore({ name, object, ...source }: OpenedFile): OpenedFile {
    return { ...this.keep(name, source, () => object), object };
  }

  get(name: string): OpenedFile {
    const file = this.files.get(name) ?? this.files.get(name.split(/[\\/]/).at(-1)!);
    if (file) return file;
    throw new FileError(
      `Heme can only read files that you open. Drag “${name}” onto the window, or choose it with the + button.`,
    );
  }

  /** Keep a script of commands. Returns what the `run` command calls it. */
  async addScript(file: File): Promise<string> {
    const name = file.name.replace(/["',;#]/g, '_');
    try {
      this.scripts.set(name, await file.text());
    } catch (cause) {
      throw new FileError(`“${file.name}” couldn’t be read. The file may be damaged.`, { cause });
    }
    return name;
  }

  script(name: string): string {
    const text = this.scripts.get(name) ?? this.scripts.get(name.split(/[\\/]/).at(-1)!);
    if (text !== undefined) return text;
    throw new FileError(
      `Heme can only run scripts that you open. Drag “${name}” onto the window, or choose it with the + button.`,
    );
  }

  /** What was opened, to complete names. */
  names(): { files: readonly string[]; scripts: readonly string[] } {
    return { files: [...this.files.keys()], scripts: [...this.scripts.keys()] };
  }

  /** The same file again keeps its names; another one with that name gets a number. */
  private keep(
    name: string,
    source: StructureSource,
    object: (file: string) => string,
  ): OpenedFile {
    const dot = name.indexOf('.', 1);
    for (let n = 1; ; n++) {
      const free = n === 1 ? name : `${name.slice(0, dot)}_${n}${name.slice(dot)}`;
      const there = this.files.get(free);
      if (there && isSame(there.data, source.data)) return there;
      if (there) continue;
      const file = { ...source, name: free, object: object(free) };
      this.files.set(free, file);
      return file;
    }
  }

  private freeName(file: string, objects: readonly string[]): string {
    const base = objectName(describeFile(file)!.base);
    const taken = new Set(
      [...objects, ...Array.from(this.files.values(), ({ object }) => object)].map((name) =>
        name.toLowerCase(),
      ),
    );
    let name = base;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base}_${n}`;
    return name;
  }
}

/** Files are recognised by their first bytes, since some have lost their `.gz`. */
async function unzip(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (data[0] !== 0x1f || data[1] !== 0x8b) return data;
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function isSame(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
