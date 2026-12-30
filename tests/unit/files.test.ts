import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { again } from '../../src/files';

const FILE = 'https://heme.test/assets/part.js';
const missing = () =>
  Promise.reject(new TypeError(`Failed to fetch dynamically imported module: ${FILE}`));
const quick = [0, 0, 0];
const asked = vi.fn<(url: string, options: RequestInit) => Promise<Response>>();
const answer = (type: string, status = 200) =>
  Promise.resolve(new Response('', { status, headers: { 'content-type': type } }));

beforeEach(() => {
  asked.mockReset();
  vi.stubGlobal('fetch', asked);
  vi.stubGlobal('document', { querySelectorAll: () => [] });
});
afterEach(() => vi.unstubAllGlobals());

test('loads a part at once if it is there', async () => {
  expect(await again(() => Promise.resolve(1), [], quick)).toBe(1);
  expect(asked).not.toHaveBeenCalled();
});

test('asks the host again for a part that is missing', async () => {
  asked.mockImplementation(() => answer('text/html; charset=utf-8'));
  const load = vi.fn(missing).mockImplementationOnce(missing).mockImplementationOnce(missing);
  load.mockResolvedValueOnce(2 as never);
  expect(await again(load, [], quick)).toBe(2);
  expect(asked).toHaveBeenCalledTimes(2);
  expect(asked).toHaveBeenCalledWith(FILE, { cache: 'no-cache' });
});

test('says so when a part stays missing', async () => {
  asked.mockImplementation(() => answer('text/html', 404));
  await expect(again(missing, [], quick)).rejects.toMatchObject({ code: 'missing-file' });
});

test('doesn’t keep trying when the files are there and something else is wrong', async () => {
  asked.mockImplementation(() => answer('text/javascript'));
  const load = vi.fn(() => Promise.reject(new Error(`broken ${FILE}`)));
  await expect(again(load, [], quick)).rejects.toThrow('broken');
  expect(load).toHaveBeenCalledTimes(2);
});
