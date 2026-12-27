import { bigEndian, joined, letters } from './bytes';

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function checksum(bytes: ArrayLike<number>): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Where the first chunk ends, which is always the same one: the signature and the size. */
const HEAD = 33;

/** Say in a PNG how large it is meant to be, so that programs place it at that size. */
export async function withDensity(png: Blob, dpi: number): Promise<Blob> {
  const perMetre = bigEndian(Math.round(dpi / 0.0254), 4);
  const chunk = [...letters('pHYs'), ...perMetre, ...perMetre, 1];
  const density = joined([bigEndian(9, 4), chunk, bigEndian(checksum(chunk), 4)]);
  return new Blob([png.slice(0, HEAD), density, png.slice(HEAD)], { type: 'image/png' });
}
