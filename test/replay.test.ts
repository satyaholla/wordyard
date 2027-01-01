import { describe, expect, it } from "vitest";
import { act, advanceClock, newGame, type Action, type GameState } from "../src/shared/engine";
import { mainWord, readBoard } from "../src/shared/replay";
import { DEFAULT_SETTINGS, type Settings } from "../src/shared/settings";
import { viewFor } from "../src/shared/view";

const start = (settings: Partial<Settings> = {}, players = 2) =>
  newGame(Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), { ...DEFAULT_SETTINGS, ...settings }, { now: 0, random: () => 0 });
/** The current player acts, unless someone else is named. No words are valid. */
const run = (g: GameState, action: Action, who = g.players[g.turn].id, now = 0) =>
  act(g, who, action, { now, random: () => 0, isWord: () => false, define: () => null });
const opening = (g: GameState): Action => ({
  type: "play",
  placements: g.players[g.turn].rack.slice(0, 2).map((t, i) => ({ cell: 112 + i, letter: t === "?" ? "E" : t, blank: t === "?" })),
});

describe("replay history", () => {
  it("keeps the position at the start and after every move", () => {
    const g0 = start();
    const g1 = run(g0, opening(g0));
    const g2 = run(g1, { type: "challenge" });
    const g3 = run(g2, { type: "exchange", tiles: g2.players[g2.turn].rack.slice(0, 2) });
    const g4 = run(g3, { type: "resign" }, "p0");
    const states = [g0, g1, g2, g3, g4];
    expect(g4.history).toHaveLength(g4.log.length + 1);
    states.forEach((g, i) => {
      const moment = g4.history![i];
      expect(readBoard(moment.board)).toEqual(g.board);
      expect(moment.racks).toEqual(g.players.map((p) => p.rack.join("")));
      expect(moment).toMatchObject({ scores: g.players.map((p) => p.score), bagCount: g.bag.length, turn: g.result ? null : g.turn });
    });
    expect(g4.history![1].board).not.toBe(g4.history![2].board);
  });
  it("records each missed turn, but not added time", () => {
    let g = start({ clock: "move" });
    g = run(g, { type: "extend" }, g.players[1].id);
    expect(g.history).toHaveLength(1);
    g = advanceClock(g, 60 * 60_000);
    expect(g.result).not.toBeNull();
    expect(g.history).toHaveLength(g.log.length + 1);
  });
  it("tells blanks apart", () =>
    expect(readBoard("a.B")).toEqual([{ letter: "A", blank: true }, null, { letter: "B", blank: false }]));
  it("has no turn while a final play waits for a decision", () => {
    const g = start({ challenge: "points" });
    g.bag = [];
    g.players[g.turn].rack = ["A", "?"];
    const after = run(g, opening(g));
    expect(after.pending?.final).toBe(true);
    expect(after.history!.at(-1)!.turn).toBeNull();
  });
  it("is only sent once the game is over", () => {
    const g = start({}, 3);
    const one = run(g, { type: "resign" }, "p0");
    expect(one.history).toHaveLength(2);
    for (const id of ["p0", "p1"]) expect(viewFor(one, id).history).toBeNull();
    const over = run(one, { type: "resign" }, "p1");
    expect(viewFor(over, "p0").history).toHaveLength(3);
  });
  it("copes with games from before replays were recorded", () => {
    const g = start();
    delete g.history;
    const over = run(g, { type: "resign" });
    expect(viewFor(over, "p0").history).toBeNull();
  });
});

describe("a play's main word", () => {
  const tiles = (...cells: number[]) => cells.map((cell) => ({ cell, letter: "A", blank: false }));
  it("is the one its tiles are laid along", () => expect(mainWord({ placements: tiles(112, 113), words: ["AS", "QUARTZ"] })).toBe("AS"));
  it("is the longer one for a single tile", () => {
    expect(mainWord({ placements: tiles(112), words: ["AS", "CATS"] })).toBe("CATS");
    expect(mainWord({ placements: tiles(112), words: ["CATS", "AS"] })).toBe("CATS");
  });
});
