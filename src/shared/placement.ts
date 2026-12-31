import { BONUSES, CENTER, LETTER_VALUES, RACK_SIZE, SIZE } from "./board";

export interface Cell { letter: string; blank: boolean }
export type Board = (Cell | null)[];
export interface Placement { cell: number; letter: string; blank: boolean }
export interface Evaluation { words: string[]; score: number }

/** A player tried something the rules don't allow. The message is shown to them. */
export class RuleError extends Error {}

/** Checks that a placement is legal and scores it. Does not check the words themselves. */
export function evaluate(board: Board, placements: Placement[]): Evaluation {
  if (placements.length < 1 || placements.length > RACK_SIZE) throw new RuleError("Place at least one tile.");
  const placed = new Map<number, Placement>();
  for (const p of placements) {
    if (!Number.isInteger(p.cell) || p.cell < 0 || p.cell >= SIZE * SIZE || !/^[A-Z]$/.test(p.letter))
      throw new RuleError("Invalid tile.");
    if (board[p.cell] || placed.has(p.cell)) throw new RuleError("That square is already taken.");
    placed.set(p.cell, p);
  }

  const cells = [...placed.keys()].sort((a, b) => a - b);
  const row = (c: number) => Math.floor(c / SIZE);
  const col = (c: number) => c % SIZE;
  const sameRow = cells.every((c) => row(c) === row(cells[0]));
  const sameCol = cells.every((c) => col(c) === col(cells[0]));
  if (!sameRow && !sameCol) throw new RuleError("Tiles must be in one row or column.");

  const at = (c: number): Cell | null => board[c] ?? placed.get(c) ?? null;
  const step = sameRow ? 1 : SIZE;
  for (let c = cells[0]; c <= cells[cells.length - 1]; c += step)
    if (!at(c)) throw new RuleError("Tiles can't have gaps between them.");

  if (board.every((c) => !c)) {
    if (!placed.has(CENTER)) throw new RuleError("The first play must cover the center square.");
    if (cells.length < 2) throw new RuleError("The first play must use at least 2 tiles.");
  } else if (!cells.some((c) => neighbors(c).some((n) => board[n]))) {
    throw new RuleError("Tiles must connect to a word on the board.");
  }

  const words: string[] = [];
  let score = 0;
  const scoreWord = (from: number, dir: 1 | typeof SIZE) => {
    const inLine = (c: number) => c >= 0 && c < SIZE * SIZE && (dir === SIZE || row(c) === row(from));
    let c = from;
    while (inLine(c - dir) && at(c - dir)) c -= dir;
    let word = "", sum = 0, multiplier = 1;
    for (; inLine(c) && at(c); c += dir) {
      const tile = at(c)!;
      let value = tile.blank ? 0 : LETTER_VALUES[tile.letter];
      if (placed.has(c)) {
        const bonus = BONUSES[c];
        if (bonus === "DL") value *= 2;
        if (bonus === "TL") value *= 3;
        if (bonus === "DW") multiplier *= 2;
        if (bonus === "TW") multiplier *= 3;
      }
      word += tile.letter;
      sum += value;
    }
    if (word.length > 1) {
      words.push(word);
      score += sum * multiplier;
    }
  };

  const main = sameRow ? 1 : SIZE;
  const cross = sameRow ? SIZE : 1;
  scoreWord(cells[0], main);
  for (const c of cells) scoreWord(c, cross);
  if (cells.length === RACK_SIZE) score += 50;
  return { words, score };
}

/** The squares next to this one. */
export function neighbors(c: number): number[] {
  const out: number[] = [];
  if (c >= SIZE) out.push(c - SIZE);
  if (c < SIZE * (SIZE - 1)) out.push(c + SIZE);
  if (c % SIZE > 0) out.push(c - 1);
  if (c % SIZE < SIZE - 1) out.push(c + 1);
  return out;
}
