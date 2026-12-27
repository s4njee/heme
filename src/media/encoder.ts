import { GifWriter } from './gif';
import { writeMp4 } from './mp4';
import type { Sample, Track } from './samples';
import { writeWebm } from './webm';

export const MOVIE_FORMATS = ['mp4', 'webm', 'gif'] as const;
export type MovieFormat = (typeof MOVIE_FORMATS)[number];

export class MovieError extends Error {
  override readonly name = 'MovieError';
}

export interface MovieEncoder {
  /** Pixels are red, green, blue and alpha. */
  add(pixels: Uint8ClampedArray<ArrayBuffer>): Promise<void>;
  finish(): Promise<Blob>;
  /** Give up. */
  close(): void;
}

type Size = Omit<Track, 'samples'>;

/** The best first. Which of them a browser can write depends on it and on the computer. */
const CODECS = {
  mp4: ['avc1.640033', 'avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.42e01f'],
  webm: ['vp09.00.51.08', 'vp09.00.40.08', 'vp8'],
} as const;

/** A second between pictures that stand on their own is what players need to jump to places. */
const KEY_SECONDS = 1;
/** Molecules have sharp edges on plain backgrounds, which need more than films do. */
const BITS_PER_PIXEL = 0.2;
const MOST_WAITING = 4;

export async function createEncoder(format: MovieFormat, size: Size): Promise<MovieEncoder> {
  return format === 'gif' ? gif(size) : video(format, size);
}

function gif({ width, height, frameRate }: Size): MovieEncoder {
  const writer = new GifWriter(width, height, frameRate);
  return {
    add: async (pixels) => writer.add(pixels),
    finish: async () => new Blob([writer.done()], { type: 'image/gif' }),
    close: () => {},
  };
}

async function video(format: 'mp4' | 'webm', size: Size): Promise<MovieEncoder> {
  const { width, height, frameRate } = size;
  const config = await configFor(format, size);
  const samples: Sample[] = [];
  let description: Uint8Array | null = null;
  let failure: unknown = null;
  const encoder = new VideoEncoder({
    output(chunk, metadata) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, isKey: chunk.type === 'key' });
      const found = metadata?.decoderConfig?.description;
      if (found) description ??= bytesOf(found);
    },
    error: (error) => (failure = error),
  });
  encoder.configure(config);
  const check = () => {
    if (failure) throw new MovieError('The browser couldn’t write the movie.', { cause: failure });
  };
  let index = 0;
  return {
    async add(pixels) {
      const frame = new VideoFrame(pixels, {
        format: 'RGBA',
        codedWidth: width,
        codedHeight: height,
        timestamp: Math.round((index * 1e6) / frameRate),
        duration: Math.round(1e6 / frameRate),
      });
      const keyFrame = index++ % Math.round(KEY_SECONDS * frameRate) === 0;
      check();
      encoder.encode(frame, { keyFrame });
      frame.close();
      while (encoder.encodeQueueSize > MOST_WAITING && !failure) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      check();
    },
    async finish() {
      await encoder.flush().catch((error: unknown) => (failure ??= error));
      check();
      encoder.close();
      const track: Track = { width, height, frameRate, samples };
      if (format === 'webm') {
        const codec = config.codec === 'vp8' ? 'V_VP8' : 'V_VP9';
        return new Blob([writeWebm(track, codec)], { type: 'video/webm' });
      }
      if (!description) throw new MovieError('The browser couldn’t write the movie.');
      return new Blob([writeMp4(track, description)], { type: 'video/mp4' });
    },
    close() {
      if (encoder.state !== 'closed') encoder.close();
    },
  };
}

async function configFor(format: 'mp4' | 'webm', size: Size): Promise<VideoEncoderConfig> {
  const { width, height, frameRate } = size;
  if (typeof VideoEncoder !== 'undefined') {
    for (const codec of CODECS[format]) {
      const config: VideoEncoderConfig = {
        codec,
        width,
        height,
        framerate: frameRate,
        bitrate: Math.round(width * height * frameRate * BITS_PER_PIXEL),
        ...(format === 'mp4' ? { avc: { format: 'avc' } } : {}),
      };
      const answer = await VideoEncoder.isConfigSupported(config).catch(() => null);
      if (answer?.supported) return config;
    }
  }
  const other = format === 'mp4' ? '.webm' : '.mp4';
  throw new MovieError(
    `This browser can’t write .${format} movies of ${width} × ${height} pixels. Try ${other}, or a smaller .gif.`,
  );
}

const bytesOf = (data: AllowSharedBufferSource) =>
  ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice()
    : new Uint8Array(data).slice();
