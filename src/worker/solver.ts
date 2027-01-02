// Finds the highest-scoring play, by trying every word that fits on every line of the board.
import { CENTER, SIZE } from "../shared/board";
import { evaluate, neighbors, type Board, type Placement } from "../shared/placement";
import type { BestPlay } from "../shared/replay";

type Play = Omit<BestPlay, "definitions">;

/**
 * A word list as a tree of letters. The branches from each point are stored side by side, and each one holds
 * its letter (bits 0-4), whether a word ends there, whether it's the last branch, and where its own branches start.
 */
export type Lexicon = Uint32Array;
const LETTER = 31, WORD = 32, LAST = 64, NEXT = 7;
const ROOT = 1;
const BLANK = 26;
const ANY = (1 << 26) - 1;
const code = (letter: string) => letter.charCodeAt(0) - 65;

/** `text` is sorted, uppercase, newline-separated words. */
export function buildLexicon(text: string): Lexicon {
  const words = text.split("\n").filter(Boolean);
  const nodes = new Uint32Array(text.length + 2);
  let size = ROOT;
  // Adds the branches for words[from..to), which all share their first `depth` letters and have more.
  const add = (from: number, to: number, depth: number): number => {
    const starts: number[] = [];
    for (let i = from; i < to; i++)
      if (i === from || words[i].charCodeAt(depth) !== words[i - 1].charCodeAt(depth)) starts.push(i);
    const first = size;
    size += starts.length;
    starts.forEach((start, n) => {
      const end = starts[n + 1] ?? to;
      const ends = words[start].length === depth + 1;
      const rest = ends ? start + 1 : start;
      const next = rest < end ? add(rest, end, depth + 1) : 0;
      nodes[first + n] = (next << NEXT) | (n === starts.length - 1 ? LAST : 0) | (ends ? WORD : 0) | (words[start].charCodeAt(depth) - 65);
    });
    return first;
  };
  if (words.length) add(0, words.length, 0);
  else nodes[ROOT] = LAST | LETTER; // Matches no letter.
  return nodes.slice(0, Math.max(size, ROOT + 1));
}

/** The branch for a letter, or 0. */
function follow(lexicon: Lexicon, branches: number, letter: number): number {
  for (let n = branches; n; n++) {
    if ((lexicon[n] & LETTER) === letter) return lexicon[n];
    if (lexicon[n] & LAST) return 0;
  }
  return 0;
}

/** Which letters make a valid word between these two runs of tiles, as one bit each. */
function lettersBetween(lexicon: Lexicon, before: number[], after: number[]): number {
  let branches = ROOT;
  for (const letter of before) {
    branches = follow(lexicon, branches, letter) >>> NEXT;
    if (!branches) return 0;
  }
  let allowed = 0;
  for (let letter = 0; letter < 26; letter++) {
    let node = follow(lexicon, branches, letter);
    for (const next of after) node = node && follow(lexicon, node >>> NEXT, next);
    if (node & WORD) allowed |= 1 << letter;
  }
  return allowed;
}

export function bestPlay(board: Board, rack: string[], lexicon: Lexicon): Play | null {
  const held = Array<number>(27).fill(0);
  for (const t of rack) held[t === "?" ? BLANK : code(t)]++;
  const opening = board.every((c) => !c);
  const isAnchor = (cell: number) => (opening ? cell === CENTER : !board[cell] && neighbors(cell).some((n) => board[n]));
  let best: (Play & { blanks: number }) | null = null;

  const searchLine = (cellAt: (along: number, line: number) => number, line: number) => {
    const cells = Array.from({ length: SIZE }, (_, i) => cellAt(i, line));
    const tiles = cells.map((c) => (board[c] ? code(board[c].letter) : -1));
    /** Letters that also work in the word crossing each square. */
    const allowed = cells.map((_, i) => {
      if (tiles[i] >= 0) return 0;
      const before: number[] = [], after: number[] = [];
      for (let l = line - 1, t; l >= 0 && (t = board[cellAt(i, l)]); l--) before.unshift(code(t.letter));
      for (let l = line + 1, t; l < SIZE && (t = board[cellAt(i, l)]); l++) after.push(code(t.letter));
      return before.length || after.length ? lettersBetween(lexicon, before, after) : ANY;
    });
    /** Tiles needed to get from each square to one that connects to the board. */
    const needed = Array<number>(SIZE + 1).fill(Infinity);
    for (let i = SIZE - 1; i >= 0; i--) needed[i] = isAnchor(cells[i]) ? 1 : needed[i + 1] + (tiles[i] < 0 ? 1 : 0);

    const placed: Placement[] = [];
    const walk = (i: number, branches: number, connected: boolean) => {
      if (i === SIZE || !branches) return;
      const left = rack.length - placed.length;
      if (tiles[i] < 0 && !left) return;
      if (!connected && needed[i] > left) return;
      for (let n = branches; ; n++) {
        const node = lexicon[n];
        const letter = node & LETTER;
        if (tiles[i] === letter) step(i, node, connected);
        else if (tiles[i] < 0 && (allowed[i] >> letter) & 1) {
          for (const from of [letter, BLANK]) {
            if (!held[from]) continue;
            held[from]--;
            placed.push({ cell: cells[i], letter: String.fromCharCode(65 + letter), blank: from === BLANK });
            step(i, node, connected || needed[i] === 1);
            placed.pop();
            held[from]++;
          }
        }
        if (node & LAST) return;
      }
    };
    const step = (i: number, node: number, connected: boolean) => {
      if (node & WORD && connected && !(tiles[i + 1] >= 0)) consider();
      walk(i + 1, node >>> NEXT, connected);
    };
    const consider = () => {
      const { words, score } = evaluate(board, placed);
      const blanks = placed.filter((p) => p.blank).length;
      if (!best || score > best.score || (score === best.score && blanks < best.blanks)) best = { placements: [...placed], words, score, blanks };
    };
    for (let i = 0; i < SIZE; i++) if (!(tiles[i - 1] >= 0)) walk(i, ROOT, false);
  };

  for (let line = 0; line < SIZE; line++) {
    searchLine((along, l) => l * SIZE + along, line);
    searchLine((along, l) => along * SIZE + l, line);
  }
  if (!best) return null;
  const { placements, words, score } = best as Play;
  return { placements, words, score };
}
