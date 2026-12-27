import { downloadFile } from '../download';

const SPACE = 'http://www.w3.org/2000/svg';
/** Of a picture, for each unit of the drawing: sharp enough to print. */
const DENSITY = 4;

/** Save a plot as it is on the screen, but for what is only there under the pointer. */
export async function saveFigure(
  drawing: SVGSVGElement,
  name: string,
  format: 'svg' | 'png',
  surface: string,
): Promise<void> {
  const copy = drawing.cloneNode(true) as SVGSVGElement;
  for (const live of copy.querySelectorAll('[data-live]')) live.remove();
  const { x, y, width, height } = drawing.viewBox.baseVal;
  copy.setAttribute('xmlns', SPACE);
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  copy.removeAttribute('class');
  const ground = document.createElementNS(SPACE, 'rect');
  for (const [key, value] of Object.entries({ x, y, width, height, fill: surface })) {
    ground.setAttribute(key, String(value));
  }
  copy.prepend(ground);
  const file = new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' });
  if (format === 'svg') return downloadFile(`${name}.svg`, file);

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * DENSITY);
    canvas.height = Math.round(height * DENSITY);
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
    const picture = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (picture) downloadFile(`${name}.png`, picture);
  } finally {
    URL.revokeObjectURL(url);
  }
}
