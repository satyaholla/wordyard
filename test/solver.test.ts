import { describe, expect, it } from "vitest";
import { SIZE } from "../src/shared/board";
import { evaluate, type Board, type Placement } from "../src/shared/placement";
import { bestPlay, buildLexicon } from "../src/worker/solver";

const WORDS = "AA AB AN ANT ANTS AT ATE BAN BAT BE BEAN BEAT BET CAT CATS EAT EN ES ETA NAB NE NET NETS QUARTZY SAT SEA SEAT SET TA TAB TAN TEA TEN ZA".split(" ").sort();
const valid = new Set(WORDS);
const lexicon = buildLexicon(`\n${WORDS.join("\n")}\n`);
const empty = (): Board => Array(SIZE * SIZE).fill(null);
const put = (board: Board, placements: Placement[]) => placements.forEach((p) => { board[p.cell] = { letter: p.letter, blank: p.blank }; });
const across = (text: string, row: number, col: number): Placement[] => [...text].map((letter, i) => ({ cell: row * SIZE + col + i, letter, blank: false }));

/** Tries every word everywhere, with no shortcuts. */
function bruteForce(board: Board, rack: string[]): number | null {
  let best: number | null = null;
  const place = (word: string, cells: number[], i: number, left: string[], placed: Placement[]) => {
    if (i === word.length) {
      try {
        const { words, score } = evaluate(board, placed);
        if (words.includes(word) && words.every((w) => valid.has(w)) && score > (best ?? -1)) best = score;
      } catch { /* Not a legal placement. */ }
      return;
    }
    const there = board[cells[i]];
    if (there) { if (there.letter === word[i]) place(word, cells, i + 1, left, placed); return; }
    for (const t of new Set([word[i], "?"])) {
      const at = left.indexOf(t);
      if (at >= 0) place(word, cells, i + 1, left.toSpliced(at, 1), [...placed, { cell: cells[i], letter: word[i], blank: t === "?" }]);
    }
  };
  for (const word of WORDS) for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    if (c + word.length <= SIZE) place(word, [...word].map((_, i) => r * SIZE + c + i), 0, rack, []);
    if (r + word.length <= SIZE) place(word, [...word].map((_, i) => (r + i) * SIZE + c), 0, rack, []);
  }
  return best;
}

describe("best play", () => {
  it("finds the best opening, using all 7 tiles", () => {
    const best = bestPlay(empty(), [..."ZYTRAUQ"], lexicon)!;
    expect(best).toMatchObject({ words: ["QUARTZY"], score: 126 });
    expect(best.placements).toHaveLength(7);
  });
  it("returns null when nothing fits", () => {
    expect(bestPlay(empty(), [..."QQV"], lexicon)).toBeNull();
    expect(bestPlay(empty(), [], lexicon)).toBeNull();
    expect(bestPlay(empty(), ["A", "T"], buildLexicon(""))).toBeNull();
  });
  it("uses a blank only where it has to", () => {
    const best = bestPlay(empty(), [..."CA?"], lexicon)!;
    expect(best.words).toEqual(["CAT"]);
    expect(best.placements.filter((p) => p.blank).map((p) => p.letter)).toEqual(["T"]);
  });
  it("doesn't extend invalid words that were left on the board", () => {
    const board = empty();
    put(board, across("QX", 7, 7));
    expect(bestPlay(board, [..."CATS"], lexicon)).toBeNull();
  });
  it("matches a brute-force search as games are played out", () => {
    let seed = 3;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let compared = 0;
    for (let game = 0; game < 12; game++) {
      const board = empty();
      for (let turn = 0; turn < 7; turn++) {
        const rack = Array.from({ length: 1 + random(7) }, () => "AABBCEEENNSSTTTZ??"[random(18)]);
        // More than 2 blanks can't happen in a real game.
        while (rack.filter((t) => t === "?").length > 2) rack.splice(rack.indexOf("?"), 1);
        const best = bestPlay(board, rack, lexicon);
        expect(best?.score ?? null, `${rack.join("")} in game ${game}, turn ${turn}`).toBe(bruteForce(board, rack));
        if (!best) continue;
        compared++;
        expect(evaluate(board, best.placements)).toEqual({ words: best.words, score: best.score });
        put(board, best.placements);
      }
    }
    expect(compared).toBeGreaterThan(40);
  });
});
