import { COMMANDS, resolveName, usage } from './registry';
import { split } from './split';
import { type Command, CommandError, type CommandName, type Param } from './types';

export interface ScriptLine {
  /** Where the command begins, counting from 1. */
  readonly line: number;
  readonly text: string;
}

/**
 * The commands of a script: one on each line, or several with semicolons between them. As in
 * PyMOL, `#` starts a comment and a backslash at the end continues on the next line.
 */
export function readScript(text: string): ScriptLine[] {
  const commands: ScriptLine[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = i + 1;
    let whole = stripComment(lines[i]!);
    while (/\\\s*$/.test(whole) && i + 1 < lines.length) {
      whole = `${whole.replace(/\s*\\\s*$/, ' ')}${stripComment(lines[++i]!).trimStart()}`;
    }
    const [, block] = /^\s*(python|skip|embed)\b(?!\s*end)/.exec(whole) ?? [];
    if (block) {
      const end = new RegExp(`^\\s*${block}\\s+end\\b`);
      while (i + 1 < lines.length && !end.test(lines[++i]!));
      // One mistake is enough for all of the Python in it.
      if (block !== 'skip') commands.push({ line, text: block });
      continue;
    }
    for (const part of split(whole, ';')) {
      if (part.trim()) commands.push({ line, text: part.trim() });
    }
  }
  return commands;
}

export function splitCommands(text: string): string[] {
  return readScript(text).map((command) => command.text);
}

/** Arguments that scripts have for PyMOL's sake, and that make no difference here. */
const IGNORED: ReadonlySet<string> = new Set(['quiet', 'async', 'async_', '_self']);

const PYTHON = /^(\/|cmd\.|stored\.|(python|embed|import|from|for|while|if|def|class|print|try)\b)/;

/** `name arg1, arg2, key=value`, as PyMOL writes it. */
export function parseCommand(text: string): Command {
  if (PYTHON.test(text.trim())) {
    throw new CommandError('Heme runs PyMOL’s commands, but not Python.');
  }
  const plain = text
    .trim()
    // PyMOL writes its presets as `preset.simple 4hhb`.
    .replace(/^preset\.(\w+)\s*,?\s*/i, 'preset $1, ')
    .replace(/^@\s*/, 'run ')
    .replace(/^set\s+(\w+)\s*=\s*/i, 'set $1, ');
  const [, word = '', rest = ''] = /^(\S+)\s*(.*)$/s.exec(plain) ?? [];
  const name = resolveName(word);
  const params = COMMANDS[name].params as readonly Param[];
  const args: Record<string, string> = {};

  let position = 0;
  const parts = rest.trim() === '' ? [] : split(rest, ',');
  for (const [i, part] of parts.entries()) {
    const [, key, value] = /^\s*(\w+)\s*=(.*)$/s.exec(part) ?? [];
    // `b=50` is a selection, not an argument called b: only known names count as keys.
    if (key !== undefined && params.some((p) => p.name === key)) {
      args[key] = unquote(value!);
      continue;
    }
    if (key !== undefined && IGNORED.has(key)) continue;
    const param = params[position++];
    if (!param) throw new CommandError(`Too many arguments. Usage: ${usage(name)}`);
    const text = unquote(param.rest ? parts.slice(i).join(',') : part);
    if (text !== '') args[param.name] = text;
    if (param.rest) break;
  }
  const missing = params.find((p) => p.required && !args[p.name]);
  if (missing) throw new CommandError(`Missing ${missing.name}. Usage: ${usage(name)}`);
  return { name, args } as Command;
}

/** The text a person would type for `command`: what the log shows when a button is pressed. */
export function formatCommand(command: Command): string {
  const args = command.args as Record<string, string | undefined>;
  const params = COMMANDS[command.name as CommandName].params as readonly Param[];
  const parts: string[] = [];
  let skipped = false;
  for (const { name, rest } of params) {
    const value = args[name];
    if (value === undefined || value === '') skipped = true;
    else if (skipped) parts.push(`${name}=${quote(value)}`);
    else parts.push(rest && split(value, ';').length === 1 ? value : quote(value));
  }
  return [command.name, parts.join(', ')].filter(Boolean).join(' ');
}

function stripComment(line: string): string {
  // A `#` that starts a hex colour is not a comment.
  return line.replace(/(^|\s)#(?![0-9a-f]{6}\b).*$/i, '');
}

function unquote(text: string): string {
  const trimmed = text.trim();
  return /^"[^"]*"$|^'[^']*'$/.test(trimmed) ? trimmed.slice(1, -1) : trimmed;
}

function quote(text: string): string {
  // Commas inside brackets are safe; anything else that would split needs quotes.
  return split(text, ',').length > 1 || split(text, ';').length > 1 ? `"${text}"` : text;
}
