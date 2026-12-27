import { describe, expect, it } from 'vitest';
import type { Pattern, Selection } from '../../src/selection/ast';
import { NOT_YET } from '../../src/selection/keywords';
import { parseSelection, SelectionError } from '../../src/selection/parser';

const objects = ['4hhb', '1crn'];

/** The parsed selection with a bracket around every operation, to show what belongs to what. */
function structureOf(text: string): string {
  const pattern = (p: Pattern) => ('text' in p ? p.text : `${p.from ?? ''}..${p.to ?? ''}`);
  const write = (s: Selection): string => {
    switch (s.kind) {
      case 'class':
        return s.name;
      case 'match':
        return `${s.property} ${s.patterns.map(pattern).join('+')}`;
      case 'compare':
        return `${s.quantity}${s.operator}${s.value}`;
      case 'object':
        return s.names.join('+');
      case 'and':
      case 'or':
      case 'except':
        return `(${write(s.left)} ${s.kind} ${write(s.right)})`;
      case 'within':
      case 'near_to':
      case 'beyond':
        return `(${write(s.of)} ${s.kind} ${s.distance} of ${write(s.target)})`;
      case 'around':
      case 'expand':
        return `(${write(s.of)} ${s.kind} ${s.distance})`;
      case 'extend':
        return `(${write(s.of)} extend ${s.bonds})`;
      case 'state':
        return `state ${s.state}`;
      case 'complete':
        return `${s.level}(${write(s.of)})`;
      default:
        return `${s.kind}(${write(s.of)})`;
    }
  };
  return write(parseSelection(text, objects));
}

describe('what belongs to what', () => {
  // Worked out from the operator strengths in PyMOL's Selector.cpp.
  it.each([
    ['chain A or chain B and name CA', '(chain A or (chain B and name CA))'],
    ['not chain A and name CA', '(not(chain A) and name CA)'],
    ['name CA - chain A or resn HEM', '((name CA except chain A) or resn HEM)'],
    ['byres polymer within 4 of resn HEM', 'residue((polymer within 4 of resn HEM))'],
    ['byres name CA and chain A', 'residue((name CA and chain A))'],
    ['chain A and polymer around 4', '((chain A and polymer) around 4)'],
    ['chain A or resn HEM around 4 and name CA', '(((chain A or resn HEM) around 4) and name CA)'],
    ['polymer within 4 of resn HEM and chain A', '(polymer within 4 of (resn HEM and chain A))'],
    [
      'polymer within 4 of resn HEM within 3 of chain A',
      '((polymer within 4 of resn HEM) within 3 of chain A)',
    ],
    ['chain A and byres name FE around 3', '(chain A and residue((name FE around 3)))'],
    ['neighbor elem FE or name CA', 'neighbor((elem FE or name CA))'],
    ['bound_to elem FE or name CA', '(bound_to(elem FE) or name CA)'],
    ['(chain A or chain B) and name CA', '((chain A or chain B) and name CA)'],
    ['polymer and name CA extend 2', '((polymer and name CA) extend 2)'],
  ])('%s', (text, expected) => expect(structureOf(text)).toBe(expected));
});

describe('spelling', () => {
  it.each([
    ['', 'all'],
    ['*', 'all'],
    ['CHAIN A AND NAME CA', '(chain A and name CA)'],
    ['c. A & (n. CA | r. HEM)', '(chain A and (name CA or resn HEM))'],
    ['!c. A', 'not(chain A)'],
    ['b>50 & q<=0.5', '(b>50 and q<=0.5)'],
    ['b == -1.5', 'b=-1.5'],
    ['br. all w. 4 of e. FE', 'residue((all within 4 of elem FE))'],
    ['polymer nto. 4 of c. A', '(polymer near_to 4 of chain A)'],
    ['resi 10-20+30+52A', 'resi 10..20+30+52A'],
    ['resi 10:20', 'resi 10..20'],
    ['resi :5+100-', 'resi ..5+100..'],
    ['resi \\-5+\\-3-4', 'resi -5+-3..4'],
    ['chain A:C', 'chain A..C'],
    ["name O5'+C5'", "name O5'+C5'"],
    ["alt ''+A", 'alt +A'],
    ['name C*', 'name C*'],
    ['4HHB', '4hhb'],
    ['%4hhb and model 1c*', '(4hhb and 1crn)'],
    ['*h* or *c*', '(4hhb or 1crn)'],
    ['state 2', 'state 2'],
    [
      '/4hhb/E/A/HIS`87/CA`B',
      '((((((4hhb and segi E) and chain A) and resn HIS) and resi 87) and name CA) and alt B)',
    ],
    ['A/45/CA', '((chain A and resi 45) and name CA)'],
    ['A/HEM/', '(chain A and resn HEM)'],
    ['45/CA+CB', '(resi 45 and name CA+CB)'],
    ['/4hhb', '4hhb'],
    ['/////CA', 'name CA'],
  ])('%s', (text, expected) => expect(structureOf(text)).toBe(expected));
});

describe('mistakes', () => {
  // The caret line is part of the message, so it is checked as people see it.
  it('shows where the mistake is', () => {
    expect(() => parseSelection('polymer and chian A', objects)).toThrow(
      [
        'Unknown word “chian”. Did you mean “chain”?',
        '  polymer and chian A',
        '              ^^^^^',
      ].join('\n'),
    );
  });

  it.each([
    ['chain A and', 'stops too early', 11],
    ['chain', '“chain” needs a value, as in chain A', 5],
    ['chain and name CA', '“chain” needs a value', 6],
    ['resi>10', '“resi” needs a value', 4],
    ['chain A resn HEM', 'Put “and” or “or” before “resn”', 8],
    ['(chain A resn HEM)', 'Put “and” or “or” before “resn”', 9],
    ['(chain A', '“(” is never closed', 0],
    ['chain A)', 'no “(” to go with', 7],
    ['()', 'nothing between', 0],
    ['and chain A', '“and” needs a selection before it', 0],
    ['around 4', '“around” needs a selection before it', 0],
    ['chain A around', '“around” needs a distance', 14],
    ['chain A around -4', '“around” needs a distance', 15],
    ['chain A within 4', '“of” is missing, as in within 4 of chain A', 16],
    ['chain A within 4 chain B', '“of” is missing', 17],
    ['b 50', '“b” needs <, <=, =, >= or >', 2],
    ['b > high', 'needs a number', 4],
    ['resi 10 - 20', 'without spaces', 10],
    ['chain A+ B', 'Write lists without spaces', 6],
    ['resi -5', 'Write \\-5 for a negative number, or :5 for', 5],
    ['resi 20-10', 'runs backwards. Write 10-20', 5],
    ['resi HIS', 'Residue names go with resn', 5],
    ['HEM', 'Did you mean “resn HEM”?', 0],
    ['A', 'Did you mean “chain A”?', 0],
    ['4hbb', 'Did you mean “4hhb”?', 0],
    ['solv', 'Did you mean “solvent”?', 0],
    ['model 9zzz', 'no object called “9zzz”', 6],
    ['/9zzz//A', 'no object called “9zzz”', 0],
    ['a/b/c/d/e/f', 'at most five parts', 0],
    ['name "CA', 'never closed', 5],
    ['state 0', 'States count from 1', 6],
    ['state 1.5', 'States count from 1', 6],
    ['chain A in chain B', '“in” is a PyMOL keyword that Heme doesn’t support yet', 8],
  ])('%s', (text, message, position) => {
    let error: unknown;
    try {
      parseSelection(text, objects);
    } catch (thrown) {
      error = thrown;
    }
    expect(error).toBeInstanceOf(SelectionError);
    expect((error as SelectionError).message).toContain(message);
    expect((error as SelectionError).start).toBe(position);
  });

  it('names every PyMOL keyword that is still missing', () => {
    for (const keyword of NOT_YET) {
      expect(() => parseSelection(keyword, objects)).toThrow('doesn’t support yet');
    }
  });

  it('never fails in any other way, whatever is typed', () => {
    const words =
      `chain A and or not ( ) b > 5 resi 1-3 \\-2 + - * / // A/1/CA ' " % within 4 of around byres
       4hhb resn state 1 , : name C* neighbor = extend 2`.split(/\s+/);
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 20_000; i++) {
      const text = Array.from({ length: 1 + random(8) }, () => words[random(words.length)]);
      try {
        parseSelection(text.join(random(4) ? ' ' : ''), objects);
      } catch (error) {
        if (!(error instanceof SelectionError)) throw new Error(text.join(' '), { cause: error });
      }
    }
  });
});
