import { ByteWriter } from './bytes';

/** Five bits each of red, green and blue: finer steps don't show among 256 colours. */
const CELLS = 1 << 15;
const cellOf = (pixels: ArrayLike<number>, i: number) =>
  ((pixels[i]! >> 3) << 10) | ((pixels[i + 1]! >> 3) << 5) | (pixels[i + 2]! >> 3);
const channel = (cell: number, which: number) => (cell >> (10 - 5 * which)) & 31;

/** A GIF that starts again when it ends. Each picture has a palette of its own. */
export class GifWriter {
  private readonly out = new ByteWriter();
  private readonly delay: number;

  constructor(
    private readonly width: number,
    private readonly height: number,
    frameRate: number,
  ) {
    // Browsers slow down what is faster than this.
    this.delay = Math.max(2, Math.round(100 / frameRate));
    const { out } = this;
    out.text('GIF89a');
    out.short(width);
    out.short(height);
    out.write([0x70, 0, 0]);
    out.write([0x21, 0xff, 11]);
    out.text('NETSCAPE2.0');
    out.write([3, 1, 0, 0, 0]);
  }

  /** `pixels` are red, green, blue and alpha. */
  add(pixels: ArrayLike<number>): void {
    const { out, width, height } = this;
    const { palette, nearest } = reduce(pixels);
    const indices = new Uint8Array(width * height);
    for (let i = 0; i < indices.length; i++) indices[i] = nearest[cellOf(pixels, i * 4)]!;
    out.write([0x21, 0xf9, 4, 4]);
    out.short(this.delay);
    out.write([0, 0]);
    out.byte(0x2c);
    [0, 0, width, height].forEach((value) => out.short(value));
    out.byte(0x87);
    out.write(palette);
    compress(indices, out);
  }

  done(): Uint8Array<ArrayBuffer> {
    this.out.byte(0x3b);
    return this.out.done();
  }
}

/** The 256 colours that stand for all of them, by halving the largest group of colours again and again. */
function reduce(pixels: ArrayLike<number>): { palette: Uint8Array; nearest: Uint8Array } {
  const counts = new Uint32Array(CELLS);
  const sums = new Float64Array(CELLS * 3);
  for (let i = 0; i < pixels.length; i += 4) {
    const cell = cellOf(pixels, i);
    counts[cell]!++;
    for (let c = 0; c < 3; c++) sums[cell * 3 + c]! += pixels[i + c]!;
  }
  const cells: number[] = [];
  counts.forEach((count, cell) => count > 0 && cells.push(cell));
  let groups = [groupOf(cells, counts)];
  while (groups.length < 256) {
    const widest = groups.reduce((a, b) => (b.weight > a.weight ? b : a));
    if (widest.weight === 0) break;
    groups = groups.filter((group) => group !== widest);
    const { axis } = widest;
    const sorted = widest.cells.sort((a, b) => channel(a, axis) - channel(b, axis));
    const half = sorted.reduce((sum, cell) => sum + counts[cell]!, 0) / 2;
    let [at, passed] = [0, 0];
    while (at < sorted.length - 1 && (passed += counts[sorted[at]!]!) < half) at++;
    const cut = Math.max(1, Math.min(at + 1, sorted.length - 1));
    groups.push(groupOf(sorted.slice(0, cut), counts), groupOf(sorted.slice(cut), counts));
  }
  const palette = new Uint8Array(768);
  const nearest = new Uint8Array(CELLS);
  groups.forEach(({ cells }, i) => {
    const total = cells.reduce((sum, cell) => sum + counts[cell]!, 0);
    for (let c = 0; c < 3; c++) {
      const sum = cells.reduce((all, cell) => all + sums[cell * 3 + c]!, 0);
      palette[i * 3 + c] = Math.round(sum / Math.max(total, 1));
    }
    for (const cell of cells) nearest[cell] = i;
  });
  return { palette, nearest };
}

interface Group {
  readonly cells: number[];
  /** Which of red, green and blue its colours differ most in. */
  readonly axis: number;
  /** How much there is to gain from halving it. */
  readonly weight: number;
}

function groupOf(cells: number[], counts: Uint32Array): Group {
  let [axis, extent, total] = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    let [low, high] = [31, 0];
    for (const cell of cells) {
      low = Math.min(low, channel(cell, c));
      high = Math.max(high, channel(cell, c));
    }
    if (high - low > extent) [axis, extent] = [c, high - low];
  }
  for (const cell of cells) total += counts[cell]!;
  // By the root, or a plain background would get most of the colours.
  return { cells, axis, weight: extent * Math.sqrt(total) };
}

const CLEAR = 256;
const END = 257;

/** GIF's own compression: a table of the runs that were seen, which starts anew when it is full. */
function compress(indices: Uint8Array, out: ByteWriter): void {
  out.byte(8);
  let block: number[] = [];
  let [bits, held] = [0, 0];
  const push = (byte: number) => {
    block.push(byte);
    if (block.length < 255) return;
    out.byte(255);
    out.write(block);
    block = [];
  };
  const emit = (code: number, size: number) => {
    held |= code << bits;
    bits += size;
    while (bits >= 8) {
      push(held & 255);
      held >>>= 8;
      bits -= 8;
    }
  };
  let size = 9;
  let next = END + 1;
  let table = new Map<number, number>();
  emit(CLEAR, size);
  let run = indices[0]!;
  for (let i = 1; i < indices.length; i++) {
    const index = indices[i]!;
    const key = run * 256 + index;
    const known = table.get(key);
    if (known !== undefined) {
      run = known;
      continue;
    }
    emit(run, size);
    if (next < 4096) {
      table.set(key, next);
      if (next === 1 << size && size < 12) size++;
      next++;
    } else {
      emit(CLEAR, size);
      table = new Map();
      [size, next] = [9, END + 1];
    }
    run = index;
  }
  emit(run, size);
  emit(END, size);
  if (bits > 0) push(held & 255);
  if (block.length > 0) {
    out.byte(block.length);
    out.write(block);
  }
  out.byte(0);
}
