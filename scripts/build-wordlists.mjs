// Normalizes wordlists/*.txt for the server. Each line's first word is used, so lists with definitions work too.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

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
  const words = existsSync(source)
    ? [...new Set(readFileSync(source, "utf8").split(/\r?\n/).map((l) => l.trim().split(/\s+/)[0].toUpperCase()))]
        .filter((w) => /^[A-Z]{2,15}$/.test(w))
        .sort()
    : [];
  writeFileSync(new URL(`${id}.txt`, out), words.length ? `\n${words.join("\n")}\n` : "");
  console.log(`${id}: ${words.length ? `${words.length} words` : "not installed"}`);
}
