import { isLight } from '../../color';
import type { DrawingOptions, Rgb } from '../../types';

export interface LabelLook {
  readonly text: Rgb;
  readonly borderColor: Rgb;
  /** As a fraction of the height of the letters. */
  readonly borderWidth: number;
  readonly background: boolean;
  readonly backgroundColor: Rgb;
  readonly backgroundMargin: number;
}

const [BLACK, WHITE] = [0x000000, 0xffffff];

/** The colours of labels. What nobody chose is what can be read best on what is behind it. */
export function labelLook(
  {
    labelColor,
    labelOutline,
    labelBackground,
  }: Pick<DrawingOptions, 'labelColor' | 'labelOutline' | 'labelBackground'>,
  sceneIsLight: boolean,
): LabelLook {
  const boxed = labelBackground !== null;
  const behind = boxed ? isLight(labelBackground) : sceneIsLight;
  const text = labelColor ?? (behind ? BLACK : WHITE);
  // Letters stand out from a box as they are.
  const outlined = labelOutline === null ? !boxed : labelOutline !== 'none';
  const usual = isLight(text) ? BLACK : WHITE;
  return {
    text,
    borderColor: typeof labelOutline === 'number' ? labelOutline : usual,
    borderWidth: outlined ? 0.2 : 0,
    background: boxed,
    backgroundColor: labelBackground ?? BLACK,
    backgroundMargin: 0.5,
  };
}
