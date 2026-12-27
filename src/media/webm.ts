import { bigEndian, joined, letters } from './bytes';
import type { Track } from './samples';

type Bytes = ArrayLike<number>;

/** `id` as hexadecimal digits. Sizes always take eight bytes, which is simplest. */
function element(id: string, ...content: Bytes[]): Uint8Array<ArrayBuffer> {
  const size = content.reduce((sum, { length }) => sum + length, 0);
  const name = id.match(/../g)!.map((digits) => parseInt(digits, 16));
  return joined([name, [1, ...bigEndian(size, 7)], ...content]);
}

const uint = (id: string, value: number) => element(id, bigEndian(value, value > 0xffff ? 4 : 2));
const text = (id: string, value: string) => element(id, letters(value));
function float(id: string, value: number) {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  return element(id, bytes);
}

/** A WebM file with one track, of which `codec` is `V_VP9` or `V_VP8`. */
export function writeWebm(track: Track, codec: string): Uint8Array<ArrayBuffer> {
  const { samples, width, height, frameRate } = track;
  /** In milliseconds. */
  const time = (sample: number) => Math.round((sample * 1000) / frameRate);
  const header = element(
    '1a45dfa3',
    uint('4286', 1),
    uint('42f7', 1),
    uint('42f2', 4),
    uint('42f3', 8),
    text('4282', 'webm'),
    uint('4287', 4),
    uint('4285', 2),
  );
  const info = element(
    '1549a966',
    uint('2ad7b1', 1_000_000),
    float('4489', (samples.length * 1000) / frameRate),
    text('4d80', 'Heme'),
    text('5741', 'Heme'),
  );
  const tracks = element(
    '1654ae6b',
    element(
      'ae',
      uint('d7', 1),
      uint('73c5', 1),
      uint('9c', 0),
      text('86', codec),
      uint('83', 1),
      uint('23e383', Math.round(1e9 / frameRate)),
      element('e0', uint('b0', width), uint('ba', height)),
    ),
  );
  // One cluster from each picture that stands on its own, which is where players can go to.
  const starts = samples.flatMap(({ isKey }, i) => (isKey || i === 0 ? [i] : []));
  const clusters = starts.map((start, n) => {
    const blocks = samples.slice(start, starts[n + 1]).map(({ data, isKey }, i) => {
      const since = time(start + i) - time(start);
      return element('a3', [0x81, ...bigEndian(since, 2), isKey ? 0x80 : 0], data);
    });
    return element('1f43b675', uint('e7', time(start)), ...blocks);
  });
  let place = info.length + tracks.length;
  const cues = element(
    '1c53bb6b',
    ...starts.map((start, n) => {
      const at = place;
      place += clusters[n]!.length;
      return element(
        'bb',
        uint('b3', time(start)),
        element('b7', uint('f7', 1), element('f1', bigEndian(at, 6))),
      );
    }),
  );
  return joined([header, element('18538067', info, tracks, ...clusters, cues)]);
}
