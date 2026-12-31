// Normalizes wordlists/*.txt for the server. Each line is a word, then optionally its definition.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { formatDefinitions, listDefinitions } from "./definitions.mjs";

const root = new URL("..", import.meta.url);

// ENABLE is public domain. It's downloaded once rather than stored in the repository.
const ENABLE_URL = "https://raw.githubusercontent.com/dolph/dictionary/master/enable1.txt";
const ENABLE_SHA256 = "3f16130220645692ed49c7134e24a18504c2ca55b3c012f7290e3e77c63b1a89";
const enable = new URL("wordlists/enable.txt", root);
if (!existsSync(enable)) {
  const response = await fetch(ENABLE_URL);
  if (!response.ok) throw new Error(`Couldn't download the ENABLE word list (${response.status}).`);
  const data = Buffer.from(await response.arrayBuffer());
  if (createHash("sha256").update(data).digest("hex") !== ENABLE_SHA256) throw new Error("The ENABLE word list has changed. Check it before using it.");
  mkdirSync(new URL("wordlists/", root), { recursive: true });
  writeFileSync(enable, data);
}

const out = new URL("src/worker/generated/", root);
mkdirSync(out, { recursive: true });
for (const id of ["nwl", "collins", "enable"]) {
  const source = new URL(`wordlists/${id}.txt`, root);
  const lines = existsSync(source)
    ? readFileSync(source, "utf8").split(/\r?\n/)
        .map((l) => l.trim().match(/^(\S+)\s*(.*)$/)).filter(Boolean)
        .map(([, word, rest]) => [word.toUpperCase(), rest])
        .filter(([word]) => /^[A-Z]{2,15}$/.test(word))
    : [];
  const words = [...new Set(lines.map(([word]) => word))].sort();
  writeFileSync(new URL(`${id}.txt`, out), words.length ? `\n${words.join("\n")}\n` : "");
  // ENABLE has no definitions of its own, so its come from Wiktionary. See build-definitions.mjs.
  if (id === "enable") writeFileSync(new URL("enable-definitions.txt", out), gunzipSync(readFileSync(new URL("data/enable-definitions.txt.gz", root))));
  else writeFileSync(new URL(`${id}-definitions.txt`, out), formatDefinitions(listDefinitions(lines)));
  console.log(`${id}: ${words.length ? `${words.length} words` : "not installed"}`);
}
