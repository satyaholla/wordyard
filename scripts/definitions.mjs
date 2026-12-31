// Turns dictionary data into brief, one-line definitions. No I/O, so it can be tested directly.

const MAX_LENGTH = 140;

/** Cuts a definition down to its first part, at a natural break if there is one. */
export function shorten(text, max = MAX_LENGTH) {
  let s = text.replace(/\s+/g, " ").trim();
  if (s.length > max) s = s.replace(/ ?\([^()]*\)/g, "").trim();
  if (s.length <= max) return s;
  const breaks = [...s.matchAll(/;|[^.]\.(?= [A-Z])/g)].map((m) => m.index + m[0].length).filter((i) => i > 30 && i <= max);
  if (breaks.length) return s.slice(0, breaks.at(-1)).replace(/;$/, ".");
  return `${s.slice(0, s.lastIndexOf(" ", max - 1)).replace(/[,:]$/, "")}…`;
}

const capitalize = (s) => s[0].toUpperCase() + s.slice(1);

// Meanings to use only when a word has no others.
const LESS_USEFUL = new Set([
  "obsolete", "archaic", "dated", "rare", "misspelling", "nonstandard", "pronunciation-spelling", "abbreviation", "initialism", "acronym",
  "vulgar", "derogatory", "offensive", "slur",
]);
const NOT_WORDS = new Set(["symbol", "character", "name"]);

/**
 * The best meaning of each word as each part of speech. Lower ranks are better.
 * `base` is set for forms like plurals, whose meaning is another word's.
 * @typedef {{ rank: number, text: string, base: string | null }} Sense
 * @typedef {Map<string, Map<string, Sense>>} Senses
 */

/** Adds one Wiktionary entry, which is a line of the kaikki.org export. */
export function addEntry(/** @type {Senses} */ senses, entry) {
  if (NOT_WORDS.has(entry.pos)) return;
  for (const sense of entry.senses ?? []) {
    const text = sense.glosses?.at(-1)?.trim();
    if (!text) continue;
    const rank = sense.tags?.some((t) => LESS_USEFUL.has(t)) ? 1 : 0;
    if (!senses.has(entry.word)) senses.set(entry.word, new Map());
    const byPart = senses.get(entry.word);
    if (rank < (byPart.get(entry.pos)?.rank ?? Infinity))
      byPart.set(entry.pos, { rank, text, base: (sense.form_of ?? sense.alt_of)?.[0]?.word ?? null });
  }
}

/** Writes out a word's best meaning. "Plural of zoea" alone doesn't say much, so the meaning of zoea is added. */
export function writeDefinition(word, /** @type {Senses} */ senses) {
  const texts = [];
  const seen = new Set();
  // Some words, like "gothicize", are only listed with a capital.
  let next = senses.has(word) ? word : capitalize(word);
  let part = "";
  if (!senses.has(next)) {
    next = [word.replace(/s$/, ""), word.replace(/es$/, "")].find((w) => w !== word && senses.get(w)?.has("noun"));
    if (!next) return null;
    texts.push(`Plural of ${next}.`);
    part = "noun";
  }
  while (next && !seen.has(next) && senses.has(next)) {
    seen.add(next);
    const byPart = senses.get(next);
    // Stay with the same part of speech, so "waxed" explains the verb.
    if (!byPart.has(part)) part = [...byPart.keys()].reduce((best, p) => (byPart.get(p).rank < byPart.get(best).rank ? p : best));
    const { text, base } = byPart.get(part);
    texts.push(capitalize(shorten(text)).replace(/[:,;]$/, "").replace(/[^.!?…)]$|[^.!?]\)$/, "$&."));
    next = base;
  }
  return texts.join(" ");
}

/**
 * Reads the definitions some NWL and Collins files have after each word, such as
 * "AAHED <aah=v> [v]", "AAHED < AAH, to exclaim [v]", or "AA rough, cindery {lava=n} [n AAS]".
 * @param {[word: string, rest: string][]} lines
 * @returns {Map<string, string>}
 */
export function listDefinitions(lines) {
  // The part of speech is in square brackets. Other meanings and related words come after it.
  const raw = new Map(lines.map(([word, rest]) => [word, rest.split(/ \/ |\[/)[0].replace(/(^|, |\()< /g, "$1").replace("{mdash}", "\u2014").trim()]));
  const out = new Map();
  for (const [word, text] of raw) {
    const base = text.match(/^<(\w+)=\w+>$/)?.[1];
    const meaning = base ? `${base}: ${raw.get(base.toUpperCase()) ?? ""}` : text;
    const plain = meaning.replace(/[{<](\w+)=\w+[}>]/g, "$1").replace(/: $/, "");
    // Skips other things a list might have after a word, like numbers.
    if (/[a-z]{2}/.test(plain)) out.set(word, capitalize(shorten(plain)));
  }
  return out;
}

/** One "WORD<tab>definition" line each, sorted so the server can search it quickly. */
export const formatDefinitions = (definitions) =>
  [...definitions].sort(([a], [b]) => (a < b ? -1 : 1)).map(([word, text]) => `${word}\t${text}\n`).join("");
