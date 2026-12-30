import { EngineError } from './engine/types';

/** How long to wait before each new try, in seconds. */
const WAITS = [0.5, 1, 2, 4, 8, 15];

/**
 * Load a part of Heme, and try again if that fails. Right after an update a host can lack a file
 * for a while, and browsers keep its wrong answer, so ask the host again before each try.
 * `files` are addresses that the page itself doesn’t mention.
 */
export async function again<T>(
  load: () => Promise<T>,
  files: readonly string[] = [],
  waits: readonly number[] = WAITS,
): Promise<T> {
  let problem: unknown;
  let complete = false;
  for (const wait of [...waits, null]) {
    try {
      return await load();
    } catch (error) {
      // Every file is there, so something else is wrong with it.
      if (complete) throw error;
      problem = error;
    }
    if (wait === null) break;
    await new Promise((resolve) => setTimeout(resolve, 1000 * wait));
    complete = await askAgain([...files, ...filesIn(problem)]);
  }
  throw new EngineError(
    'missing-file',
    'A part of Heme didn’t load. Check your connection, then reload the page.',
    { cause: problem },
  );
}

/** Replace what the browser kept of Heme’s files, and tell whether the host has them all. */
async function askAgain(files: readonly string[]): Promise<boolean> {
  const linked = [...document.querySelectorAll('script[src], link[href]')].map((one) =>
    one instanceof HTMLScriptElement ? one.src : (one as HTMLLinkElement).href,
  );
  const code = [...linked, ...files].filter((url) => /\.(js|css)$/.test(url));
  const there = await Promise.all([...new Set(code)].map(isThere));
  return there.every(Boolean);
}

async function isThere(url: string): Promise<boolean> {
  try {
    const answer = await fetch(url, { cache: 'no-cache' });
    // The browser keeps an answer only once it has all of it.
    await answer.arrayBuffer();
    return answer.ok && !answer.headers.get('content-type')?.startsWith('text/html');
  } catch {
    return false;
  }
}

/** Most browsers name the file that they couldn’t import. */
const filesIn = (error: unknown): readonly string[] =>
  String(error).match(/https?:\/\/\S+\.js\b/g) ?? [];
