/** Looks up a word in sorted "WORD<tab>definition" lines. A binary search, because the text is several megabytes. */
export function findDefinition(lines: string, word: string): string | null {
  let from = 0;
  let to = lines.length;
  while (from < to) {
    const start = lines.lastIndexOf("\n", ((from + to) >> 1) - 1) + 1;
    const end = lines.indexOf("\n", start);
    const tab = lines.indexOf("\t", start);
    const found = lines.slice(start, tab);
    if (found === word) return lines.slice(tab + 1, end);
    if (found < word) from = end + 1;
    else to = start;
  }
  return null;
}
