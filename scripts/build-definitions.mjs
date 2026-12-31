// Rebuilds data/enable-definitions.txt.gz from Wiktionary. The result is in the repository, so this is rarely needed.
// The source is about 3.4 GB. To use a copy you've already downloaded: npm run definitions -- path/to/file.jsonl
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import { addEntry, formatDefinitions, writeDefinition } from "./definitions.mjs";

const SOURCE = "https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl";
const root = new URL("..", import.meta.url);

async function open(file) {
  if (file) return createReadStream(file);
  const response = await fetch(SOURCE);
  if (!response.ok) throw new Error(`Couldn't download the Wiktionary data (${response.status}).`);
  return Readable.fromWeb(response.body);
}

const words = readFileSync(new URL("wordlists/enable.txt", root), "utf8").split(/\r?\n/).filter((w) => /^[a-z]{2,15}$/.test(w));
const senses = new Map();
for await (const line of createInterface({ input: await open(process.argv[2]), crlfDelay: Infinity })) {
  if (line) addEntry(senses, JSON.parse(line));
}

const definitions = new Map();
for (const word of words) {
  const text = writeDefinition(word, senses);
  if (text) definitions.set(word.toUpperCase(), text);
}
mkdirSync(new URL("data/", root), { recursive: true });
writeFileSync(new URL("data/enable-definitions.txt.gz", root), gzipSync(formatDefinitions(definitions), { level: 9 }));
console.log(`Defined ${definitions.size} of ${words.length} words.`);
