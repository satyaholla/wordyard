import { describe, expect, it } from "vitest";
import { moveToSlot, shifts, slotAt, tileWidth } from "../src/client/rack";

describe("rack", () => {
  it("picks the slot nearest the tile's center", () => {
    expect([-1000, -165, -138, -137, 0, 165, 1000].map((x) => slotAt(x, 7, 55))).toEqual([0, 0, 0, 1, 3, 6, 6]);
    expect(slotAt(-10, 2, 55)).toBe(0);
    expect(slotAt(500, 1, 55)).toBe(0);
  });

  it("keeps seven tiles inside a narrow rack", () => {
    expect(tileWidth(600)).toBe(50);
    expect(tileWidth(294) * 7 + 5 * 6).toBeCloseTo(294);
  });

  it("slides only the tiles being passed", () => {
    expect([...shifts([1, 2, 3, 4], 3, 2).values()]).toEqual([0, 0, 0]);
    expect([...shifts([1, 2, 3, 4], 3, 1)]).toEqual([[1, 0], [2, 1], [4, 0]]);
    expect([...shifts([1, 2, 3, 4], 1, 3)]).toEqual([[2, -1], [3, -1], [4, -1]]);
  });

  it("closes the gap over the board and opens one for a tile coming back", () => {
    expect([...shifts([1, 2, 3], 2, null)]).toEqual([[1, 0.5], [3, -0.5]]);
    expect([...shifts([1, 2], 9, 1)]).toEqual([[1, -0.5], [2, 0.5]]);
    expect([...shifts([], 9, 0)]).toEqual([]);
  });

  it("moves a tile to a slot, ignoring tiles that are on the board", () => {
    const tiles = [1, 2, 3, 4, 5].map((id) => ({ id }));
    const move = (id: number, slot: number, onBoard: number[] = []) =>
      moveToSlot(tiles, id, slot, (t) => !onBoard.includes(t.id)).map((t) => t.id);
    expect(move(4, 0)).toEqual([4, 1, 2, 3, 5]);
    expect(move(1, 2)).toEqual([2, 3, 1, 4, 5]);
    expect(move(1, 4)).toEqual([2, 3, 4, 5, 1]);
    expect(move(5, 1, [2, 3])).toEqual([1, 2, 3, 5, 4]);
    expect(move(2, 0, [2, 3])).toEqual([2, 1, 3, 4, 5]);
    expect(move(9, 0)).toEqual([1, 2, 3, 4, 5]);
  });
});
