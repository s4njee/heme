/** Rows of text as a file for spreadsheets. */
export function toCsvText(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => `${row.map(cell).join(',')}\r\n`).join('');
}

/** Without this mark at the start, Excel takes Å and φ for something else. */
export const BYTE_ORDER_MARK = '\uFEFF';

/** Spreadsheets would run a text that starts like a formula, and split one at its commas. */
function cell(text: string): string {
  const safe = /^[=+@\t]/.test(text) || /^-(?!\d)/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
