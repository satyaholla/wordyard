import { describe, expect, it } from "vitest";
import { placeBadge } from "../src/client/badge";
import { SIZE } from "../src/shared/board";
import type { Board } from "../src/shared/placement";

const at = (r: number, c: number) => r * SIZE + c;
const board = (...cells: number[]): Board => Array.from({ length: SIZE * SIZE }, (_, i) => (cells.includes(i) ? { letter: "A", blank: false } : null));

const badgeCell = (b: Board, placed: number[]) => placeBadge(b, placed).cell;
const spot = (b: Board, placed: number[]) => placeBadge(b, placed).spot;

describe("score badge", () => {
  it("goes on the last letter of an across word and the top letter of a down word", () => {
    expect(badgeCell(board(), [at(7, 8), at(7, 7), at(7, 9)])).toBe(at(7, 9));
    expect(badgeCell(board(), [at(8, 7), at(7, 7), at(9, 7)])).toBe(at(7, 7));
  });

  it("counts letters already on the board", () => {
    expect(badgeCell(board(at(7, 9), at(7, 10)), [at(7, 7), at(7, 8)])).toBe(at(7, 10));
    expect(badgeCell(board(at(5, 7), at(6, 7)), [at(7, 7), at(8, 7)])).toBe(at(5, 7));
  });

  it("ignores words that only cross the play", () => {
    expect(badgeCell(board(at(7, 8), at(7, 9)), [at(7, 7), at(8, 7)])).toBe(at(7, 7));
    expect(badgeCell(board(at(5, 8), at(6, 8)), [at(7, 7), at(7, 8)])).toBe(at(7, 8));
  });

  it("works out the direction of a single tile", () => {
    expect(badgeCell(board(at(6, 7), at(5, 7)), [at(7, 7)])).toBe(at(5, 7));
    expect(badgeCell(board(at(7, 6)), [at(7, 7)])).toBe(at(7, 7));
    expect(badgeCell(board(at(7, 8)), [at(7, 7)])).toBe(at(7, 8));
  });

  it("stops at the edges without wrapping to another row", () => {
    expect(badgeCell(board(at(4, 0)), [at(3, 13), at(3, 14)])).toBe(at(3, 14));
    expect(badgeCell(board(at(3, 14)), [at(4, 0), at(5, 0)])).toBe(at(4, 0));
    expect(badgeCell(board(), [at(1, 7), at(0, 7)])).toBe(at(0, 7));
  });

  it("sits on the corner, and moves off it when a tile is next to it", () => {
    const across = [at(8, 5), at(8, 6)], down = [at(7, 4), at(8, 4)];
    expect(spot(board(), across)).toBe("corner");
    expect(spot(board(at(7, 6)), across)).toBe("right");
    expect(spot(board(at(7, 7)), across)).toBe("right");
    expect(spot(board(at(7, 5)), across)).toBe("corner");
    expect(spot(board(), down)).toBe("corner");
    expect(spot(board(at(7, 5)), down)).toBe("above");
    expect(spot(board(at(6, 5)), down)).toBe("above");
    expect(spot(board(at(8, 5)), down)).toBe("corner");
  });

  it("stays on the board at the right edge", () => {
    const across = [at(8, 13), at(8, 14)];
    expect(spot(board(), across)).toBe("above");
    expect(spot(board(at(7, 14)), across)).toBe("below");
    expect(spot(board(), [at(0, 14), at(1, 14)])).toBe("above");
    expect(spot(board(at(1, 0)), [at(0, 6), at(0, 7)])).toBe("corner");
  });
});
