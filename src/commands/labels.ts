import { LABEL_PROPERTIES, type LabelPart, type LabelProperty } from '../engine';
import { closest } from '../util/closest';
import { split } from './split';
import { CommandError } from './types';

/** What the menus offer. The command takes any expression. */
export const LABELS = {
  residues: { label: 'Residues', expression: 'resn+" "+resi' },
  chains: { label: 'Chains', expression: 'chain' },
  atoms: { label: 'Atom names', expression: 'name' },
  elements: { label: 'Elements', expression: 'elem' },
  b_factors: { label: 'B-factors', expression: 'b' },
} as const satisfies Record<string, { label: string; expression: string }>;

const isProperty = (text: string): text is LabelProperty =>
  (LABEL_PROPERTIES as readonly string[]).includes(text);

/**
 * PyMOL's expressions, as far as they put properties and texts together: `resn+resi`,
 * `chain+"/"+resi` or `"%s-%s" % (resn, resi)`.
 */
export function parseLabel(expression: string): LabelPart[] {
  const text = expression.trim();
  const [, , , format, , listed] = /^((["'])(.*)\2)\s*%\s*(\(?)([^()]*)\)?$/s.exec(text) ?? [];
  if (format !== undefined && listed !== undefined) return fill(format, listed.split(','));
  const parts = text.match(/"[^"]*"|'[^']*'|[^+]+|\+(?=\+|$)/g) ?? [];
  return parts.map((part): LabelPart => {
    const one = part.trim();
    if (/^(["']).*\1$/s.test(one)) return { text: one.slice(1, -1) };
    return { property: propertyIn(one) };
  });
}

/** What `iterate` lists: like a label, but also `print(resn, resi)` or `resn, resi`. */
export function parseExpressions(expression: string): LabelPart[] {
  const [, inside] = /^print\s*\((.*)\)$/s.exec(expression.trim()) ?? [];
  const text = inside ?? expression;
  if (/(^|[^=!<>])=(?!=)|\bstored\b|\.append\b/.test(text)) {
    throw new CommandError('Heme’s iterate can only list properties, not change or collect them.');
  }
  return split(text, ',').flatMap((one, i): LabelPart[] => [
    ...(i > 0 ? [{ text: ' ' }] : []),
    ...parseLabel(one),
  ]);
}

/** Put a property in place of every `%s`, as Python does. */
function fill(format: string, names: string[]): LabelPart[] {
  const texts = format.split(/%(?:\.?\d*)?[sdf]/);
  const wanted = names.filter((name) => name.trim());
  if (texts.length - 1 !== wanted.length) {
    throw new CommandError(
      `The label has room for ${texts.length - 1} values, but there are ${wanted.length}.`,
    );
  }
  return texts.flatMap((text, i): LabelPart[] => [
    ...(i > 0 ? [{ property: propertyIn(wanted[i - 1]!) }] : []),
    ...(text ? [{ text }] : []),
  ]);
}

function propertyIn(text: string): LabelProperty {
  const name = text.trim().toLowerCase();
  if (isProperty(name)) return name;
  const suggestion = closest(name, LABEL_PROPERTIES);
  throw new CommandError(
    `A label can’t show “${text.trim()}”. ${
      suggestion ? `Did you mean “${suggestion}”?` : `It can show ${LABEL_PROPERTIES.join(', ')}.`
    } Put other text in quotes.`,
  );
}
