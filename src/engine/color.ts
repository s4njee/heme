import type { Legend, Rgb } from './types';

/** The colour `at` a place on a ramp, from 0 at its first colour to 1 at its last. */
export function onRamp(colors: readonly Rgb[], at: number): Rgb {
  const place = Math.min(1, Math.max(0, at)) * (colors.length - 1);
  const i = Math.min(Math.floor(place), colors.length - 2);
  if (i < 0) return colors[0]!;
  return blend(colors[i]!, colors[i + 1]!, place - i);
}

function blend(a: Rgb, b: Rgb, part: number): Rgb {
  const channel = (shift: number) => {
    const [from, to] = [(a >> shift) & 255, (b >> shift) & 255];
    return Math.round(from + (to - from) * part) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

/** Whether dark things stand out on it better than light ones. */
export function isLight(color: Rgb): boolean {
  const [r, g, b] = [(color >> 16) & 255, (color >> 8) & 255, color & 255];
  return 0.3 * r + 0.59 * g + 0.11 * b >= 0x80;
}

export function toHex(color: Rgb): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

/** Objects that were coloured together share a legend. */
export function distinctLegends(legends: Iterable<Legend>): Legend[] {
  return [...new Map([...legends].map((legend) => [JSON.stringify(legend), legend])).values()];
}
