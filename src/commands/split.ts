/** The parts of `text` between separators that are outside of quotes and brackets. */
export function split(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = '';
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === quoted) quoted = '';
    } else if (opensQuote(text, i)) quoted = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === separator && depth <= 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** A quote mark in the middle of a word is a prime, as in the atom name O5'. */
function opensQuote(text: string, i: number): boolean {
  return (text[i] === '"' || text[i] === "'") && (i === 0 || /[\s,=(+]/.test(text[i - 1]!));
}
