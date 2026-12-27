import type { CapturedImage, Legend } from '../engine';
import { distinctLegends, toHex } from '../engine/color';
import { CommandError } from '../commands/types';
import { withDensity } from '../media/png';
import { downloadFile } from './download';

/** Sizes on screen, in CSS pixels. They grow with the pixel density of the picture. */
const MARGIN = 16;
const WIDTH = 220;
const LINE = 18;
const BAR = 10;
const GAP = 14;
const FONT = '12px system-ui, sans-serif';

type Pen = OffscreenCanvasRenderingContext2D;

/** The letters of legends in print, compared to those on screen: 7 points instead of 9. */
const IN_PRINT = 0.78;
const SCREEN_DPI = 96;

/** Save a picture as a file, with its legends in the bottom right corner (E4-S7). */
export async function savePicture(
  filename: string,
  picture: CapturedImage,
  dpi?: number,
): Promise<{ width: number; height: number }> {
  const { image, ...size } = await composePicture(picture, dpi);
  downloadFile(filename, dpi === undefined ? image : await withDensity(image, dpi));
  return size;
}

/** Browsers let a page write to the clipboard only right after a click, so ask before drawing. */
export async function copyPicture(
  picture: Promise<CapturedImage>,
): Promise<{ width: number; height: number }> {
  const composed = picture.then((taken) => composePicture(taken));
  // Whatever goes wrong with it is said below.
  composed.catch(() => {});
  try {
    const image = composed.then((done) => done.image);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
  } catch (cause) {
    await composed;
    throw new CommandError('The browser didn’t let Heme copy the picture. Save it instead.', {
      cause,
    });
  }
  const { width, height } = await composed;
  return { width, height };
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** As a URL that has the whole picture in it. */
export async function makeThumbnail({ image }: CapturedImage): Promise<string> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [bitmap.width, bitmap.height];
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas.toDataURL('image/webp', 0.8);
}

async function composePicture(
  { image, legends, light, scale }: CapturedImage,
  dpi?: number,
): Promise<{ image: Blob; width: number; height: number }> {
  const bitmap = await createImageBitmap(image);
  const { width, height } = bitmap;
  const canvas = new OffscreenCanvas(width, height);
  const pen = canvas.getContext('2d')!;
  pen.drawImage(bitmap, 0, 0);
  bitmap.close();
  const wanted = dpi === undefined ? scale : (dpi / SCREEN_DPI) * IN_PRINT;
  // Small pictures would have nothing but a legend.
  const size = Math.min(wanted, width / (WIDTH + 2 * MARGIN) / 3);
  pen.scale(size, size);
  drawLegends(pen, distinctLegends(legends), width / size, height / size, light);
  return { image: await canvas.convertToBlob({ type: 'image/png' }), width, height };
}

function drawLegends(
  pen: Pen,
  legends: readonly Legend[],
  width: number,
  height: number,
  light: boolean,
): void {
  pen.font = FONT;
  pen.textBaseline = 'middle';
  const left = width - MARGIN - WIDTH;
  let bottom = height - MARGIN;
  const strong = light ? '#1a1616' : '#f4f0f0';
  const soft = light ? '#575050' : '#b3adad';
  for (const legend of legends.toReversed()) {
    const notes = legend.note ? wrap(pen, legend.note) : [];
    const body = legend.kind === 'ramp' ? BAR + 4 + LINE : legend.keys.length * LINE;
    let y = bottom - (LINE + body + notes.length * LINE);
    bottom = y - GAP;
    const write = (text: string, x: number, color: string, align: CanvasTextAlign = 'left') => {
      pen.fillStyle = color;
      pen.textAlign = align;
      pen.fillText(text, x, y + LINE / 2);
    };
    write(legend.title, left, strong);
    y += LINE;
    if (legend.kind === 'ramp') {
      const gradient = pen.createLinearGradient(left, 0, left + WIDTH, 0);
      legend.colors.forEach((color, i) =>
        gradient.addColorStop(i / Math.max(1, legend.colors.length - 1), toHex(color)),
      );
      pen.fillStyle = gradient;
      pen.fillRect(left, y + 2, WIDTH, BAR);
      y += BAR + 4;
      legend.labels.forEach((label, i, { length }) => {
        const align = i === 0 ? 'left' : i === length - 1 ? 'right' : 'center';
        write(label, left + (WIDTH * i) / Math.max(1, length - 1), soft, align);
      });
      y += LINE;
    } else {
      for (const { label, color } of legend.keys) {
        pen.fillStyle = toHex(color);
        pen.fillRect(left, y + (LINE - BAR) / 2, BAR, BAR);
        write(shorten(pen, label, WIDTH - BAR - 8), left + BAR + 8, soft);
        y += LINE;
      }
    }
    for (const line of notes) {
      write(line, left, soft);
      y += LINE;
    }
  }
}

function wrap(pen: Pen, text: string): string[] {
  const lines = [''];
  for (const word of text.split(' ')) {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (pen.measureText(longer).width <= WIDTH) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

function shorten(pen: Pen, text: string, width: number): string {
  if (pen.measureText(text).width <= width) return text;
  let end = text.length;
  while (end > 0 && pen.measureText(`${text.slice(0, end)}…`).width > width) end--;
  return `${text.slice(0, end).trimEnd()}…`;
}
