import collins from "./generated/collins.txt";
import enable from "./generated/enable.txt";
import nwl from "./generated/nwl.txt";
import type { WordListId } from "../shared/settings";

// Each list is one string of newline-separated words. Searching it directly avoids building a big Set at startup.
const LISTS: Record<WordListId, string> = { nwl, collins, enable };

export const installedLists = (Object.keys(LISTS) as WordListId[]).filter((id) => LISTS[id].length > 0);

export const isWord = (list: WordListId, word: string) => LISTS[list].includes(`\n${word}\n`);

const twoLetter = new Map<WordListId, string[]>();
export function twoLetterWords(list: WordListId): string[] {
  let words = twoLetter.get(list);
  if (!words) twoLetter.set(list, (words = LISTS[list].match(/(?<=\n)[A-Z]{2}(?=\n)/g) ?? []));
  return words;
}
