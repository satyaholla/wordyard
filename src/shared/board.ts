export const SIZE = 15;
export const CENTER = 7 * SIZE + 7;
export const RACK_SIZE = 7;

export type Bonus = "TW" | "DW" | "TL" | "DL" | null;

// T = triple word, D = double word, t = triple letter, d = double letter.
const TOP_HALF = [
  "T..d...T...d..T",
  ".D...t...t...D.",
  "..D...d.d...D..",
  "d..D...d...D..d",
  "....D.....D....",
  ".t...t...t...t.",
  "..d...d.d...d..",
  "T..d...D...d..T",
];
const CODES: Record<string, Bonus> = { T: "TW", D: "DW", t: "TL", d: "DL", ".": null };

export const BONUSES: Bonus[] = [...TOP_HALF, ...TOP_HALF.slice(0, 7).reverse()]
  .join("")
  .split("")
  .map((c) => CODES[c]);

export const LETTER_VALUES: Record<string, number> = {
  A: 1, B: 3, C: 3, D: 2, E: 1, F: 4, G: 2, H: 4, I: 1, J: 8, K: 5, L: 1, M: 3,
  N: 1, O: 1, P: 3, Q: 10, R: 1, S: 1, T: 1, U: 1, V: 4, W: 4, X: 8, Y: 4, Z: 10, "?": 0,
};

const COUNTS: Record<string, number> = {
  A: 9, B: 2, C: 2, D: 4, E: 12, F: 2, G: 3, H: 2, I: 9, J: 1, K: 1, L: 4, M: 2,
  N: 6, O: 8, P: 2, Q: 1, R: 6, S: 4, T: 6, U: 4, V: 2, W: 2, X: 1, Y: 2, Z: 1, "?": 2,
};

/** All 100 tiles, unshuffled. "?" is a blank. */
export const fullBag = (): string[] =>
  Object.entries(COUNTS).flatMap(([letter, n]) => Array<string>(n).fill(letter));

/** Tiles this player can't see: whatever is in the bag or on someone else's rack. */
export function unseenTiles(board: ({ letter: string; blank: boolean } | null)[], rack: string[]): string[] {
  const unseen = fullBag();
  for (const t of [...rack, ...board.flatMap((c) => (c ? [c.blank ? "?" : c.letter] : []))]) unseen.splice(unseen.indexOf(t), 1);
  return unseen;
}

export const rackValue = (rack: string[]) => rack.reduce((sum, t) => sum + LETTER_VALUES[t], 0);
