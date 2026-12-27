import { describe, expect, it } from 'vitest';
import { formatCommand, parseCommand, splitCommands } from '../../src/commands/parser';
import { COMMANDS, commandNames } from '../../src/commands/registry';

describe('splitCommands', () => {
  it('splits at newlines and semicolons and drops comments', () => {
    expect(splitCommands('fetch 4hhb; as cartoon # tidy\n\n# note\nreset;')).toEqual([
      'fetch 4hhb',
      'as cartoon',
      'reset',
    ]);
  });
  it('keeps hex colours, which start like comments', () => {
    expect(splitCommands('color #4a9ff0, chain A')).toEqual(['color #4a9ff0, chain A']);
  });
  it('keeps semicolons inside quotes', () => {
    expect(splitCommands('zoom "a;b"')).toEqual(['zoom "a;b"']);
  });
});

describe('parseCommand', () => {
  const args = (text: string) => parseCommand(text).args;

  it('reads arguments in order and by name', () => {
    expect(parseCommand('show sticks, resn HEM')).toEqual({
      name: 'show',
      args: { representation: 'sticks', selection: 'resn HEM' },
    });
    expect(args('show selection=chain A, representation=lines')).toEqual({
      representation: 'lines',
      selection: 'chain A',
    });
  });
  it('leaves commas inside brackets and quotes alone', () => {
    expect(args('zoom (chain A, chain B)')).toEqual({ selection: '(chain A, chain B)' });
    expect(args('zoom "a, b"')).toEqual({ selection: 'a, b' });
  });
  it('treats a prime in an atom name as part of the name', () => {
    expect(args("color red, name O5'")).toEqual({ color: 'red', selection: "name O5'" });
    expect(args("color red, name O5'+C5'")).toEqual({ color: 'red', selection: "name O5'+C5'" });
  });
  it('does not mistake a comparison for a named argument', () => {
    expect(args('zoom b=50')).toEqual({ selection: 'b=50' });
  });
  it('accepts any clear beginning of a name', () => {
    expect(parseCommand('cou all').name).toBe('count_atoms');
    expect(parseCommand('en 4hhb').name).toBe('enable');
    expect(() => parseCommand('xyzzy')).toThrow('Unknown command “xyzzy”. Type “help”');
    expect(() => parseCommand('util.c')).toThrow('could be util.cbc or util.cnc');
  });
  it('explains what is wrong', () => {
    expect(() => parseCommand('colr red')).toThrow('Did you mean “color”?');
    expect(() => parseCommand('sculpt_iterate a')).toThrow('PyMOL command that Heme doesn’t have');
    expect(() => parseCommand('cealign a, b')).toThrow('Use super.');
    expect(() => parseCommand('cmd.color("red")')).toThrow('not Python');
    expect(() => parseCommand('show')).toThrow('Missing representation. Usage: show');
    expect(() => parseCommand('reset now')).toThrow('Too many arguments');
  });
});

describe('formatCommand', () => {
  it.each([
    'fetch 4hhb',
    'show sticks, resn HEM',
    'hide selection=chain B',
    'reset',
    'zoom "a, b"',
  ])('writes “%s” back as it was typed', (text) =>
    expect(formatCommand(parseCommand(text))).toBe(text),
  );
  it('round-trips the example of every command', () => {
    for (const name of commandNames()) {
      const { example } = COMMANDS[name];
      expect(parseCommand(example).name).toBe(name);
      expect(formatCommand(parseCommand(example))).toBe(example);
    }
  });
});
