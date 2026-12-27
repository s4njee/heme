/**
 * The entries that a link asks for, as `fetch` takes them: `#/4hhb`, `#/4hhb,1mbn` or `?pdb=4hhb`.
 * Empty when it asks for none.
 */
export function codesInLink(url: URL): string {
  const hash = /^#\/(.+)$/.exec(url.hash)?.[1] ?? '';
  let text = hash || (url.searchParams.get('pdb') ?? '');
  try {
    text = decodeURIComponent(text);
  } catch {
    // A stray % sign: the ID is wrong either way, and `fetch` says so.
  }
  return text
    .split(/[\s,+/]+/)
    .filter(Boolean)
    .slice(0, 10)
    .join(' ');
}
