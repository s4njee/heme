/** The common ones; a title in capitals doesn't say which words were abbreviations. */
const ACRONYMS = /\b(?:[abz]-)?(?:dna|rna|nmr|[acgu][dt]p|nadp?h?|hiv)\b/gi;

/** Many older entries are titled in capitals, which is hard to read in a toolbar. */
export function sentenceCase(title: string): string {
  if (title !== title.toUpperCase()) return title;
  const lower = title.toLowerCase();
  return (lower.charAt(0).toUpperCase() + lower.slice(1)).replace(ACRONYMS, (word) =>
    word.toUpperCase(),
  );
}

/** “1 atom”, “4,779 atoms”. */
export function count(n: number, noun: string): string {
  const plural = /(s|x|z|ch|sh)$/.test(noun) ? 'es' : 's';
  return `${n.toLocaleString('en-US')} ${noun}${n === 1 ? '' : plural}`;
}
