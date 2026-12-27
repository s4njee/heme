import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { commandNames } from '../../src/commands/registry';
import { SETTINGS } from '../../src/commands/settings';

it('docs/commands.md has every command and setting', async () => {
  const text = await readFile(new URL('../../docs/commands.md', import.meta.url), 'utf8');
  const named = new Set([...text.matchAll(/`@?([\w.]+)[^`]*`/g)].map(([, name]) => name));
  expect(commandNames().filter((name) => !named.has(name))).toEqual([]);
  expect(Object.keys(SETTINGS).filter((name) => !named.has(name))).toEqual([]);
});
