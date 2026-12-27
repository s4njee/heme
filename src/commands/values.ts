import { closest } from '../util/closest';
import { CommandError } from './types';

export function parseNumber(text: string, name: string): number {
  const number = Number(text);
  if (text.trim() !== '' && Number.isFinite(number)) return number;
  throw new CommandError(`${name} has to be a number, not “${text.trim()}”.`);
}

/** Three numbers, as `[1, 0, -2.5]`. */
export function parseVector(text: string, name: string): readonly [number, number, number] {
  const parts = text
    .trim()
    .replace(/^[[(](.*)[\])]$/s, '$1')
    .split(/[\s,]+/)
    .filter(Boolean);
  if (parts.length === 3) {
    const [x, y, z] = parts.map((part) => parseNumber(part, name));
    return [x!, y!, z!];
  }
  throw new CommandError(`${name} has to be three numbers in brackets, such as [1, 0, 0].`);
}

export function parseSwitch(text: string): boolean {
  const word = text.trim().toLowerCase();
  if (['on', '1', 'true', 'yes'].includes(word)) return true;
  if (['off', '0', 'false', 'no'].includes(word)) return false;
  throw new CommandError(`Write on or off, not “${text.trim()}”.`);
}

export function parseChoice<T extends string>(
  text: string,
  choices: readonly T[],
  what: string,
): T {
  const wanted = text.trim().toLowerCase();
  const found = choices.find((choice) => choice === wanted);
  if (found) return found;
  const suggestion = closest(wanted, choices);
  const hint = suggestion ? ` Did you mean “${suggestion}”?` : '';
  throw new CommandError(
    `There is no ${what} “${text.trim()}”.${hint} Use ${choices.slice(0, -1).join(', ')} or ${choices.at(-1)}.`,
  );
}
