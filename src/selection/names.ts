import { KEYWORDS, NOT_YET } from './keywords';

/** `text` as the name of an object: free of characters and words that selections use. */
export function objectName(text: string): string {
  const name = text.trim().replace(/[^\p{L}\p{N}_.]+/gu, '_') || 'object';
  const word = name.toLowerCase();
  return KEYWORDS.has(word) || NOT_YET.has(word) ? `${name}_` : name;
}
