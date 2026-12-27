import { describe, expect, it } from 'vitest';
import { GifWriter } from '../../src/media/gif';
import { writeMp4 } from '../../src/media/mp4';
import { withDensity } from '../../src/media/png';
import type { Track } from '../../src/media/samples';
import { writeWebm } from '../../src/media/webm';

const track: Track = {
  width: 320,
  height: 180,
  frameRate: 25,
  samples: [
    { data: Uint8Array.of(1, 2, 3), isKey: true },
    { data: Uint8Array.of(4, 5), isKey: false },
    { data: Uint8Array.of(6, 7, 8, 9), isKey: true },
  ],
};
const latin = new TextDecoder('latin1');

/** Boxes with their type, position and size, going into those that hold others. */
function boxes(file: Uint8Array, start = 0, end = file.length, path = ''): Map<string, number[]> {
  const found = new Map<string, number[]>();
  const view = new DataView(file.buffer);
  for (let at = start; at < end;) {
    const size = view.getUint32(at);
    const name = path + latin.decode(file.subarray(at + 4, at + 8));
    if (size < 8) throw new Error(`Bad box ${name}`);
    found.set(name, [at, size]);
    if (/(moov|trak|mdia|minf|stbl)$/.test(name)) {
      for (const [key, value] of boxes(file, at + 8, at + size, `${name}/`)) found.set(key, value);
    }
    at += size;
  }
  return found;
}

describe('mp4', () => {
  it('has boxes that fit, and an index that leads to the pictures', () => {
    const file = writeMp4(track, Uint8Array.of(1, 100, 0, 40));
    const found = boxes(file);
    const table = 'moov/trak/mdia/minf/stbl/';
    for (const name of ['ftyp', 'mdat', `${table}stsd`, `${table}stts`, `${table}stss`]) {
      expect([...found.keys()]).toContain(name);
    }
    const view = new DataView(file.buffer);
    const [sizes] = found.get(`${table}stsz`)!;
    expect([0, 1, 2].map((i) => view.getUint32(sizes! + 20 + 4 * i))).toEqual([3, 2, 4]);
    const [chunks] = found.get(`${table}stco`)!;
    const first = view.getUint32(chunks! + 16);
    expect([...file.subarray(first, first + 9)]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // Pictures that players can jump to are counted from one.
    const [keys] = found.get(`${table}stss`)!;
    expect([view.getUint32(keys! + 16), view.getUint32(keys! + 20)]).toEqual([1, 3]);
  });
});

describe('webm', () => {
  it('is what it says, with all pictures in it', () => {
    const file = writeWebm(track, 'V_VP9');
    expect([...file.subarray(0, 4)]).toEqual([0x1a, 0x45, 0xdf, 0xa3]);
    const text = latin.decode(file);
    expect(text).toContain('webm');
    expect(text).toContain('V_VP9');
    for (const { data } of track.samples) expect(text).toContain(latin.decode(data));
    expect(latin.decode(writeWebm(track, 'V_VP8'))).toContain('V_VP8');
  });
});

describe('gif', () => {
  it('has a size, loops, and a picture for each that was added', () => {
    const writer = new GifWriter(4, 2, 20);
    for (const shade of [0, 120, 255]) {
      const pixels = new Uint8ClampedArray(4 * 2 * 4).fill(shade);
      writer.add(pixels);
    }
    const file = writer.done();
    expect(latin.decode(file.subarray(0, 6))).toBe('GIF89a');
    expect([file[6], file[8]]).toEqual([4, 2]);
    expect(latin.decode(file)).toContain('NETSCAPE2.0');
    expect(file.at(-1)).toBe(0x3b);
    // Each picture waits a twentieth of a second, which is five hundredths.
    const waits = latin.decode(file).split('\x21\xf9\x04').slice(1);
    expect(waits.map((text) => text.charCodeAt(1))).toEqual([5, 5, 5]);
  });
});

describe('png', () => {
  it('says how large it is in print, right after its size', async () => {
    const png = new Blob([new Uint8Array(33), Uint8Array.of(9, 9)]);
    const file = new Uint8Array(await (await withDensity(png, 300)).arrayBuffer());
    expect(file).toHaveLength(33 + 21 + 2);
    expect(latin.decode(file.subarray(37, 41))).toBe('pHYs');
    const view = new DataView(file.buffer);
    expect(view.getUint32(33)).toBe(9);
    expect(view.getUint32(41)).toBe(11811);
    expect(file[49]).toBe(1);
    expect([...file.subarray(-2)]).toEqual([9, 9]);
  });
});
