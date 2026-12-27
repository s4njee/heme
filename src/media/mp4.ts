import { bigEndian, joined, letters } from './bytes';
import type { Track } from './samples';

const u8 = (value: number) => bigEndian(value, 1);
const u16 = (value: number) => bigEndian(value, 2);
const u32 = (value: number) => bigEndian(value, 4);
const zeros = (count: number) => Array<number>(count).fill(0);

type Bytes = ArrayLike<number>;

function box(type: string, ...content: Bytes[]): Uint8Array<ArrayBuffer> {
  const size = content.reduce((sum, { length }) => sum + length, 8);
  return joined([u32(size), letters(type), ...content]);
}

/** Boxes that begin with a version and flags. */
const full = (type: string, flags: number, ...content: Bytes[]) =>
  box(type, u32(flags), ...content);

const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);
/** For the length of the movie as a whole; its pictures have a finer clock. */
const CLOCK = 1000;
/** Of the pictures: 1000 ticks each, so that any rate is exact enough. */
const TICKS = 1000;

/**
 * An MP4 file with one H.264 track. `config` is what a decoder needs first, which the encoder
 * gives. The index comes before the pictures, so that players can start before they have it all.
 */
export function writeMp4(track: Track, config: Uint8Array): Uint8Array<ArrayBuffer> {
  const { samples, width, height, frameRate } = track;
  const timescale = Math.round(frameRate * TICKS);
  const duration = Math.round((samples.length / frameRate) * CLOCK);
  const type = box('ftyp', letters('isom'), u32(0x200), letters('isomiso2avc1mp41'));

  const picture = box(
    'avc1',
    zeros(6),
    u16(1),
    zeros(16),
    u16(width),
    u16(height),
    u32(0x480000),
    u32(0x480000),
    u32(0),
    u16(1),
    zeros(32),
    u16(0x18),
    u16(0xffff),
    box('avcC', config),
  );
  const keys = samples.flatMap(({ isKey }, i) => (isKey ? [i + 1] : []));
  const index = (start: number) =>
    box(
      'moov',
      full(
        'mvhd',
        0,
        zeros(8),
        u32(CLOCK),
        u32(duration),
        u32(0x10000),
        u16(0x100),
        zeros(10),
        MATRIX,
        zeros(24),
        u32(2),
      ),
      box(
        'trak',
        full(
          'tkhd',
          3,
          zeros(8),
          u32(1),
          zeros(4),
          u32(duration),
          zeros(16),
          MATRIX,
          u32(width * 0x10000),
          u32(height * 0x10000),
        ),
        box(
          'mdia',
          full(
            'mdhd',
            0,
            zeros(8),
            u32(timescale),
            u32(samples.length * TICKS),
            u16(0x55c4),
            u16(0),
          ),
          full('hdlr', 0, zeros(4), letters('vide'), zeros(12), letters('Video'), u8(0)),
          box(
            'minf',
            full('vmhd', 1, zeros(8)),
            box('dinf', full('dref', 0, u32(1), full('url ', 1))),
            box(
              'stbl',
              full('stsd', 0, u32(1), picture),
              full('stts', 0, u32(1), u32(samples.length), u32(TICKS)),
              full('stss', 0, u32(keys.length), keys.flatMap(u32)),
              // All pictures are in one piece.
              full('stsc', 0, u32(1), u32(1), u32(samples.length), u32(1)),
              full(
                'stsz',
                0,
                u32(0),
                u32(samples.length),
                samples.flatMap(({ data }) => u32(data.length)),
              ),
              full('stco', 0, u32(1), u32(start)),
            ),
          ),
        ),
      ),
    );
  // Where the pictures begin doesn't change how long the index is.
  const start = type.length + index(0).length + 8;
  return joined([type, index(start), box('mdat', ...samples.map(({ data }) => data))]);
}
