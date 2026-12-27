import { closest } from '../util/closest';
import type { Comparison, Pattern, Property, Selection } from './ast';
import { type Keyword, KEYWORDS, NOT_YET, SUGGESTIONS } from './keywords';
import { matcher } from './patterns';

/** The message shows the expression with the wrong part underlined. */
export class SelectionError extends Error {
  override readonly name = 'SelectionError';
  constructor(
    problem: string,
    expression: string,
    readonly start: number,
    readonly end: number,
  ) {
    const underline = ' '.repeat(start) + '^'.repeat(Math.max(1, end - start));
    super(`${problem}\n  ${expression.replace(/\s/g, ' ')}\n  ${underline}`);
  }
}

/**
 * Read a PyMOL selection expression. `objects` are the names it may refer to; empty text means
 * everything.
 */
export function parseSelection(text: string, objects: readonly string[]): Selection {
  return new Parser(text, objects).parse();
}

/**
 * How tightly operators hold on to their operands, from PyMOL's own table (Selector.cpp). The
 * order matters: `byres polymer within 4 of resn HEM` completes the residues last, and
 * `chain A and polymer around 4` means `(chain A and polymer) around 4`.
 */
const STRENGTH = { complete: 20, distance: 30, or: 40, bound_to: 50, and: 60, not: 70 } as const;

interface Token {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

const EXAMPLES: Record<Property, string> = {
  chain: 'chain A',
  segi: 'segi A',
  resi: 'resi 10-20',
  resn: 'resn HIS',
  name: 'name CA',
  elem: 'elem N',
  alt: 'alt A',
  ss: 'ss H',
  id: 'id 100',
  index: 'index 100',
  copy: 'copy 2',
};

const NUMERIC: ReadonlySet<Property> = new Set(['resi', 'id', 'index', 'copy']);

class Parser {
  private readonly tokens: Token[];
  private position = 0;

  constructor(
    private readonly text: string,
    private readonly objects: readonly string[],
  ) {
    this.tokens = this.tokenize();
  }

  parse(): Selection {
    if (this.tokens.length === 0) return { kind: 'class', name: 'all' };
    const selection = this.expression(0);
    const extra = this.peek();
    if (!extra) return selection;
    if (extra.text === ')') this.fail('There is no “(” to go with this “)”.', extra);
    // Reads the rest first, because a misspelt operator is the likelier mistake.
    this.expression(0);
    this.fail(`Put “and” or “or” before “${extra.text}”.`, extra);
  }

  // ── Words ────────────────────────────────────────────────────────────────

  private tokenize(): Token[] {
    const tokens: Token[] = [];
    const { text } = this;
    let i = 0;
    while (i < text.length) {
      const start = i;
      if (/\s/.test(text[i]!)) {
        i++;
        continue;
      }
      if (/[<>=]/.test(text[i]!)) i += text[i + 1] === '=' ? 2 : 1;
      else if (/[!&|()%]/.test(text[i]!)) i++;
      else {
        while (i < text.length && !/[\s!&|()%<>=]/.test(text[i]!)) {
          // Only at the beginning of a value; anywhere else it is a prime, as in O5'.
          const quote = /["']/.test(text[i]!) && (i === start || /[+,]/.test(text[i - 1]!));
          if (quote) {
            const close = text.indexOf(text[i]!, i + 1);
            if (close < 0) {
              this.fail('This quote is never closed.', { start: i, end: i + 1 });
            }
            i = close;
          }
          i++;
        }
      }
      tokens.push({ text: text.slice(start, i), start, end: i });
    }
    return tokens;
  }

  private peek(): Token | undefined {
    return this.tokens[this.position];
  }

  private fail(problem: string, at: Pick<Token, 'start' | 'end'>): never {
    throw new SelectionError(problem, this.text, at.start, at.end);
  }

  /** Fail at the end of the text. */
  private failAtEnd(problem: string): never {
    const end = this.text.trimEnd().length;
    this.fail(problem, { start: end, end });
  }

  // ── Expressions ──────────────────────────────────────────────────────────

  /** Read operators that hold more tightly than `strength`. */
  private expression(strength: number): Selection {
    let left = this.operand();
    for (;;) {
      const token = this.peek();
      const keyword = token && keywordOf(token);
      if (!keyword) return left;
      switch (keyword.role) {
        case 'join': {
          const own = keyword.name === 'or' ? STRENGTH.or : STRENGTH.and;
          if (own <= strength) return left;
          this.position++;
          left = { kind: keyword.name, left, right: this.expression(own) };
          break;
        }
        case 'near': {
          if (STRENGTH.distance <= strength) return left;
          this.position++;
          const distance = this.number(token, 'a distance in ångströms, as in within 4 of chain A');
          const of = this.peek();
          if (of?.text.toLowerCase() !== 'of') {
            const example = `${keyword.name} ${distance} of chain A`;
            if (of) this.fail(`“of” is missing, as in ${example}.`, of);
            this.failAtEnd(`“of” is missing, as in ${example}.`);
          }
          this.position++;
          const target = this.expression(STRENGTH.distance);
          left = { kind: keyword.name, of: left, distance, target };
          break;
        }
        case 'grow': {
          if (STRENGTH.distance <= strength) return left;
          this.position++;
          if (keyword.name === 'extend') {
            const bonds = this.number(token, 'a number of bonds, as in extend 1');
            left = { kind: 'extend', of: left, bonds: Math.floor(bonds) };
          } else {
            const wanted = `a distance in ångströms, as in ${keyword.name} 4`;
            left = { kind: keyword.name, of: left, distance: this.number(token, wanted) };
          }
          break;
        }
        default:
          return left;
      }
    }
  }

  private operand(): Selection {
    const token = this.peek();
    if (!token) this.failAtEnd('The selection stops too early.');
    this.position++;
    if (token.text === '(') return this.bracketed(token);
    const keyword = keywordOf(token);
    if (!keyword) return this.word(token);

    switch (keyword.role) {
      case 'class':
        return { kind: 'class', name: keyword.name };
      case 'property': {
        const example = `a value, as in ${EXAMPLES[keyword.name]}`;
        const value = this.value(token, example);
        return this.match(keyword.name, value.text, value);
      }
      case 'quantity': {
        const operator = this.value(token, `a comparison, as in ${keyword.name} > 50`, true);
        const comparison = operator.text === '==' ? '=' : operator.text;
        if (!/^(<=?|>=?|=)$/.test(comparison)) {
          this.fail(`“${token.text}” needs <, <=, =, >= or >, as in ${token.text} > 50.`, operator);
        }
        return {
          kind: 'compare',
          quantity: keyword.name,
          operator: comparison as Comparison,
          value: this.number(operator, `a number, as in ${keyword.name} > 50`, true),
        };
      }
      case 'object': {
        const name = this.value(token, 'the name of an object');
        const names = this.objectsCalled(unquote(name.text));
        if (names.length === 0) {
          const suggestion = closest(name.text, this.objects);
          const hint = suggestion ? ` Did you mean “${suggestion}”?` : '';
          this.fail(`There is no object called “${name.text}”.${hint}`, name);
        }
        return { kind: 'object', names };
      }
      case 'state': {
        const state = this.number(token, 'a number, as in state 1');
        if (state >= 1 && Number.isInteger(state)) return { kind: 'state', state };
        this.fail('States count from 1.', this.previous());
      }
      // eslint-disable-next-line no-fallthrough -- fail() never returns
      case 'not':
        return { kind: 'not', of: this.expression(STRENGTH.not) };
      case 'bonded': {
        const strength = keyword.name === 'bound_to' ? STRENGTH.bound_to : STRENGTH.complete;
        return { kind: keyword.name, of: this.expression(strength) };
      }
      case 'complete':
        return {
          kind: 'complete',
          level: keyword.level,
          of: this.expression(STRENGTH.complete),
        };
      case 'join':
      case 'near':
      case 'grow':
        this.fail(`“${token.text}” needs a selection before it.`, token);
    }
  }

  private bracketed(open: Token): Selection {
    if (this.peek()?.text === ')') {
      this.fail('There is nothing between these brackets.', { ...open, end: this.peek()!.end });
    }
    const inner = this.expression(0);
    const close = this.peek();
    if (!close) this.fail('This “(” is never closed.', open);
    if (close.text !== ')') {
      this.expression(0);
      this.fail(`Put “and” or “or” before “${close.text}”.`, close);
    }
    this.position++;
    return inner;
  }

  /** An object's name, or a path such as `/4hhb//A/87/CA` or `A/87/CA`. */
  private word(token: Token): Selection {
    if (token.text.includes('/')) return this.path(token);
    const names = this.objectsCalled(unquote(token.text));
    if (names.length > 0) return { kind: 'object', names };
    this.unknown(token);
  }

  private unknown(token: Token): never {
    const { text } = token;
    const word = text.toLowerCase();
    if (/^[<>=]/.test(text)) this.fail(`“${text}” needs b, q, x, y or z before it.`, token);
    if (NOT_YET.has(word)) {
      this.fail(`“${word}” is a PyMOL keyword that Heme doesn’t support yet.`, token);
    }
    if (/^-?\d+(-\d*)?$/.test(text)) {
      this.fail('For residue numbers, write resi 10 or resi 10-20, without spaces.', token);
    }
    const suggestion =
      (/^[A-Z]$/.test(text) ? `chain ${text}` : null) ??
      (/^[A-Z0-9]{2,3}$/.test(text) ? `resn ${text}` : null) ??
      closest(word, this.objects) ??
      (word.length > 2 ? SUGGESTIONS.find((keyword) => keyword.startsWith(word)) : null) ??
      (word.length > 3 ? closest(word, SUGGESTIONS) : null);
    const hint = suggestion ? ` Did you mean “${suggestion}”?` : '';
    this.fail(`Unknown word “${text}”.${hint}`, token);
  }

  /** PyMOL's `/object/segi/chain/resi/name`, or its last parts without the first slash. */
  private path(token: Token): Selection {
    const fromStart = token.text.startsWith('/');
    const parts = token.text.slice(fromStart ? 1 : 0).split('/');
    if (parts.length > 5)
      this.fail('A path has at most five parts: /object/segi/chain/resi/name.', token);
    const found: Selection[] = [];
    parts.forEach((part, i) => {
      const [value = '', extra = ''] = part.split('`');
      const given = (text: string) => text !== '' && text !== '*';
      const add = (property: Property, text: string) => {
        if (given(text)) found.push(this.match(property, text, token));
      };
      switch (fromStart ? i : i + 5 - parts.length) {
        case 0: {
          if (!given(value)) break;
          const names = this.objectsCalled(value);
          if (names.length === 0) this.fail(`There is no object called “${value}”.`, token);
          found.push({ kind: 'object', names });
          break;
        }
        case 1:
          add('segi', value);
          break;
        case 2:
          add('chain', value);
          break;
        case 3:
          // A residue's number, its name, or both, as in HIS`87.
          add(/^[\\:]?-?\d/.test(value) ? 'resi' : 'resn', value);
          add('resi', extra);
          break;
        case 4:
          add('name', value);
          add('alt', extra);
          break;
      }
    });
    return found.length === 0
      ? { kind: 'class', name: 'all' }
      : found.reduce((left, right) => ({ kind: 'and', left, right }));
  }

  // ── Values ───────────────────────────────────────────────────────────────

  /** The word after `keyword`. */
  private value(keyword: Token, wanted: string, comparison = false): Token {
    const token = this.peek();
    if (!token) this.failAtEnd(`“${keyword.text}” needs ${wanted}.`);
    const isValue = comparison || !/^([!&|()%]|[<>=]=?|and|or|not)$/i.test(token.text);
    if (!isValue) this.fail(`“${keyword.text}” needs ${wanted}.`, token);
    this.position++;
    return token;
  }

  private number(after: Token, wanted: string, negative = false): number {
    const token = this.value(after, wanted);
    const number = Number(token.text);
    if (!/\d/.test(token.text) || !Number.isFinite(number) || (number < 0 && !negative)) {
      this.fail(`“${after.text}” needs ${wanted}.`, token);
    }
    return number;
  }

  private previous(): Token {
    return this.tokens[this.position - 1]!;
  }

  private objectsCalled(name: string): string[] {
    const matches = matcher([wildcardOrText(name)], false);
    return this.objects.filter((object) => matches(object));
  }

  /** A list such as `A+B`, `10-20+30` or `C*`. */
  private match(property: Property, list: string, at: Token): Selection {
    const items = list.match(/(["']).*?\1(?=[+,]|$)|[^+,]+|(?<=^|[+,])(?=[+,]|$)/g) ?? [''];
    const patterns = items.map((item): Pattern => {
      if (/^(["']).*\1$/s.test(item)) return { kind: 'text', text: item.slice(1, -1) };
      if (item === '') {
        this.fail('Write lists without spaces, as in A+B.', at);
      }
      if (NUMERIC.has(property)) return this.numeric(property, item, at);
      const ends = item.split(':');
      if (ends.length === 2 && !item.includes('*')) {
        const [from, to] = ends;
        return { kind: 'letters', ...(from && { from }), ...(to && { to }) };
      }
      return wildcardOrText(item.replace(/\\(.)/g, '$1'));
    });
    return { kind: 'match', property, patterns };
  }

  private numeric(property: Property, item: string, at: Token): Pattern {
    if (item.includes('*')) return { kind: 'wildcard', text: item };
    // PyMOL reads `resi -5` as “up to 5”, which is rarely what was meant.
    if (item.startsWith('-')) {
      this.fail(
        `Write \\${item} for a negative number, or ${item.replace('-', ':')} for everything up to it.`,
        at,
      );
    }
    const number = String.raw`(?:\\-)?\d+[A-Za-z]?`;
    if (new RegExp(`^${number}$`).test(item)) {
      return { kind: 'text', text: item.replace('\\', '') };
    }
    const range = new RegExp(`^(${number})?[-:](${number})?$`).exec(item);
    if (!range || (!range[1] && !range[2])) {
      const hint = property === 'resi' ? ' Residue names go with resn, as in resn HIS.' : '';
      this.fail(`“${item}” isn’t a number or a range, as in ${EXAMPLES[property]}.${hint}`, at);
    }
    // Ranges go by number alone, so 52A lies within 50-60.
    const [from, to] = [range[1], range[2]].map((end) =>
      end === undefined ? undefined : parseInt(end.replace('\\', ''), 10),
    );
    if (from !== undefined && to !== undefined && from > to) {
      this.fail(`“${item}” runs backwards. Write ${to}-${from}.`, at);
    }
    return {
      kind: 'numbers',
      ...(from !== undefined && { from }),
      ...(to !== undefined && { to }),
    };
  }
}

function keywordOf(token: Token): Keyword | undefined {
  return KEYWORDS.get(token.text.toLowerCase());
}

function wildcardOrText(text: string): Pattern {
  return { kind: text.includes('*') ? 'wildcard' : 'text', text };
}

function unquote(text: string): string {
  return /^(["']).*\1$/s.test(text) ? text.slice(1, -1) : text;
}
