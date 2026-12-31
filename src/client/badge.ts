import { SIZE } from "../shared/board";
import type { Board } from "../shared/placement";

/** Where the badge sits on its square. Everything but "corner" keeps it clear of a neighboring tile. */
export type Spot = "corner" | "above" | "right" | "below";

/**
 * Which square shows a play's score: the last letter of an across word, or the top letter of a down word.
 * It goes on the top right corner, unless that would cover part of another tile. The square after an across
 * word and the one above a down word are always empty, so it moves into those.
 */
export function placeBadge(board: Board, placed: number[]): { cell: number; spot: Spot } {
  const col = (cell: number) => cell % SIZE;
  const taken = (cell: number) => !!board[cell] || placed.includes(cell);
  const left = (cell: number) => col(cell) > 0 && taken(cell - 1);
  const right = (cell: number) => col(cell) < SIZE - 1 && taken(cell + 1);
  let cell = Math.max(...placed);
  const across = placed.length > 1 ? placed.some((c) => col(c) !== col(cell)) : left(cell) || right(cell);
  if (across) while (right(cell)) cell += 1;
  else while (taken(cell - SIZE)) cell -= SIZE;

  const above = taken(cell - SIZE);
  if (col(cell) === SIZE - 1) return { cell, spot: above && !taken(cell + SIZE) ? "below" : "above" };
  const crowded = above || right(cell) || taken(cell - SIZE + 1);
  return { cell, spot: !crowded ? "corner" : across ? "right" : "above" };
}
