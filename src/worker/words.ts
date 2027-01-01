import collins from "./generated/collins.txt";
import collinsDefinitions from "./generated/collins-definitions.txt";
import enable from "./generated/enable.txt";
import enableDefinitions from "./generated/enable-definitions.txt";
import nwl from "./generated/nwl.txt";
import nwlDefinitions from "./generated/nwl-definitions.txt";
import { findDefinition } from "../shared/definitions";
import type { WordListId } from "../shared/settings";
import { buildLexicon, type Lexicon } from "./solver";

// Each list is one string of newline-separated words. Searching it directly avoids building a big Set at startup.
const LISTS: Record<WordListId, string> = { nwl, collins, enable };

export const installedLists = (Object.keys(LISTS) as WordListId[]).filter((id) => LISTS[id].length > 0);

export const isWord = (list: WordListId, word: string) => LISTS[list].includes(`\n${word}\n`);

const DEFINITIONS: Record<WordListId, string> = { nwl: nwlDefinitions, collins: collinsDefinitions, enable: enableDefinitions };

/** From the list's own file if it defines the word, then Wiktionary (ENABLE's definitions), then Collins if it's installed. */
export const define = (list: WordListId, word: string) =>
  findDefinition(DEFINITIONS[list], word) ?? findDefinition(enableDefinitions, word) ?? findDefinition(collinsDefinitions, word);

const lexicons = new Map<WordListId, Lexicon>();
/** The list in the form the solver needs. Built the first time it's used. */
export function lexicon(list: WordListId): Lexicon {
  let built = lexicons.get(list);
  if (!built) lexicons.set(list, (built = buildLexicon(LISTS[list])));
  return built;
}

const twoLetter = new Map<WordListId, string[]>();
export function twoLetterWords(list: WordListId): string[] {
  let words = twoLetter.get(list);
  if (!words) twoLetter.set(list, (words = LISTS[list].match(/(?<=\n)[A-Z]{2}(?=\n)/g) ?? []));
  return words;
}
