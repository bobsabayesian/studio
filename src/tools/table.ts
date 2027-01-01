/** Tables typed, pasted from a spreadsheet, or read from a CSV file. */
export interface Table { head: string[]; rows: string[][] }

/** Tab, semicolon or comma between cells, whichever the first line has; quotes round cells that hold one. The first row names the columns when nothing in it is a number. */
export function readTable(text: string): Table {
  const first = text.replace(/^\ufeff/, '').split(/\r?\n/).find((l) => l.trim()) ?? '', by = first.includes('\t') ? '\t' : first.includes(';') ? ';' : ',';
  const rows: string[][] = [[]];
  let cell = '', quoted = false;
  const s = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) { cell = ''; quoted = true; }
    else if (c === by) { rows[rows.length - 1]!.push(cell.trim()); cell = ''; }
    else if (c === '\n') { rows[rows.length - 1]!.push(cell.trim()); cell = ''; rows.push([]); }
    else cell += c;
  }
  rows[rows.length - 1]!.push(cell.trim());
  const full = rows.filter((r) => r.some((c) => c)), wide = Math.max(0, ...full.map((r) => r.length));
  const even = full.map((r) => Array.from({ length: wide }, (_, i) => r[i] ?? ''));
  const named = even.length > 1 && even[0]!.every((c) => readNumber(c) === null);
  return { head: named ? even[0]!.map((c, i) => c || `Column ${i + 1}`) : Array.from({ length: wide }, (_, i) => `Column ${i + 1}`), rows: named ? even.slice(1) : even };
}
/** "1,234.5", "1.234,5", "12 %", "$3" and "-4" as numbers; null when it is not one. */
export function readNumber(text: string): number | null {
  let t = text.replace(/[\s\u00a0$€£%]/g, '').replace(/^[−–]/, '-');
  if (!/\d/.test(t)) return null;
  const comma = t.lastIndexOf(','), dot = t.lastIndexOf('.');
  // the later of the two marks is the decimal one; a lone comma before exactly three digits separates thousands
  if (comma >= 0 && (dot > comma || (dot < 0 && /^-?\d{1,3}(,\d{3})+$/.test(t)))) t = t.replace(/,/g, '');
  else if (comma >= 0) t = t.replace(/\./g, '').replace(',', '.');
  return /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t) ? Number(t) : null;
}
