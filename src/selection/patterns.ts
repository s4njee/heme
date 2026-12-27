import type { Pattern } from './ast';

const escape = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&');

/** A test for whether a value matches any of `patterns`. `number` is what number ranges look at. */
export function matcher(
  patterns: readonly Pattern[],
  caseSensitive: boolean,
): (text: string, number?: number) => boolean {
  const fold = caseSensitive ? (s: string) => s : (s: string) => s.toUpperCase();
  const tests = patterns.map((pattern): ((text: string, number: number) => boolean) => {
    switch (pattern.kind) {
      case 'text': {
        const wanted = fold(pattern.text);
        return (text) => text === wanted;
      }
      case 'wildcard': {
        const parts = fold(pattern.text).split('*');
        const expression = new RegExp(`^${parts.map(escape).join('.*')}$`);
        return (text) => expression.test(text);
      }
      case 'numbers': {
        const { from = -Infinity, to = Infinity } = pattern;
        return (_text, number) => number >= from && number <= to;
      }
      case 'letters': {
        const from = fold(pattern.from ?? '');
        const to = pattern.to === undefined ? undefined : fold(pattern.to);
        return (text) => text >= from && (to === undefined || text <= to);
      }
    }
  });
  return (text, number = NaN) => {
    const folded = fold(text);
    return tests.some((test) => test(folded, number));
  };
}
