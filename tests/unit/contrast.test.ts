import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Text has to stand out from what is behind it: 4.5 to 1 for WCAG AA (E15-S5). */
const css = readFileSync(new URL('../../design-system/heme/tokens.css', import.meta.url), 'utf8');

/** The value of a token that is a plain hex colour. */
function token(name: string): string {
  const value = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})\\b`, 'i').exec(css)?.[1];
  if (!value) throw new Error(`--${name} isn’t a hex colour in tokens.css.`);
  return value;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const value = parseInt(hex.slice(at, at + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(one: string, two: string): number {
  const [dark, light] = [luminance(one), luminance(two)].sort((a, b) => a - b) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

describe('contrast of the design system’s text colours', () => {
  it('is measured as WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });

  // `--text-ghost` is left out on purpose: at about 3 to 1 it is for decoration, not for words.
  const texts = ['text-primary', 'text-body', 'text-secondary', 'text-muted', 'text-faint'];
  const surfaces = ['bg-canvas', 'bg-app', 'bg-elevated', 'bg-control-active'];
  it.each(texts.flatMap((text) => surfaces.map((surface) => [text, surface] as const)))(
    '%s on %s',
    (text, surface) => {
      expect(contrast(token(text), token(surface))).toBeGreaterThanOrEqual(4.5);
    },
  );
});
