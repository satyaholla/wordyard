import { describe, expect, it } from "vitest";
import { BONUSES, fullBag, SIZE, unseenTiles } from "../src/shared/board";
import { act, advanceClock, newGame, nextClockEvent, type Action, type GameState } from "../src/shared/engine";
import { evaluate, type Board, type Placement } from "../src/shared/placement";
import { BUILT_IN_RULESETS, DEFAULT_SETTINGS, parseSettings, upgradeSettings, type Settings } from "../src/shared/settings";
import { viewFor } from "../src/shared/view";

const MIN = 60_000;
const WORDS = new Set(["CAT", "CATS", "SO", "AT", "TA", "DOG", "QUARTZY", "HORN", "FARM", "PASTE", "BIT", "PI", "AS", "IT"]);
const at = (r: number, c: number) => r * SIZE + c;
const ctx = (now = 0) => ({ now, isWord: (w: string) => WORDS.has(w), define: (w: string) => (w === "CAT" ? "A small pet." : null), random: () => 0 });
/** Lowercase means a blank. */
const word = (text: string, r: number, c: number, down = false): Placement[] =>
  [...text].map((ch, i) => ({ cell: down ? at(r + i, c) : at(r, c + i), letter: ch.toUpperCase(), blank: ch !== ch.toUpperCase() }));
const empty = (): Board => Array(SIZE * SIZE).fill(null);
const boardWith = (...plays: Placement[][]): Board => {
  const b = empty();
  for (const p of plays.flat()) b[p.cell] = { letter: p.letter, blank: p.blank };
  return b;
};
const game = (racks: string[], settings: Partial<Settings> = {}, extra: Partial<GameState> = {}): GameState => {
  const g = newGame(racks.map((_, i) => ({ id: `p${i}`, name: `P${i}` })), { ...DEFAULT_SETTINGS, ...settings }, ctx());
  g.players.forEach((p, i) => { p.id = `p${i}`; p.rack = [...racks[i]]; });
  return { ...g, ...extra };
};
const run = (g: GameState, who: number, action: Action, now = 0) => act(g, `p${who}`, action, ctx(now));
const play = (g: GameState, who: number, placements: Placement[], now = 0) => run(g, who, { type: "play", placements }, now);
const allTiles = (g: GameState) =>
  [...g.bag, ...g.players.flatMap((p) => p.rack), ...g.board.flatMap((c) => (c ? [c.blank ? "?" : c.letter] : []))].sort().join("");

describe("board", () => {
  it("has the standard bonus counts and symmetry", () => {
    const n = (b: string) => BONUSES.filter((x) => x === b).length;
    expect([n("TW"), n("DW"), n("TL"), n("DL")]).toEqual([8, 17, 12, 24]);
    for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
      expect(BONUSES[at(r, c)]).toBe(BONUSES[at(c, r)]);
      expect(BONUSES[at(r, c)]).toBe(BONUSES[at(14 - r, c)]);
    }
  });
  it("has 100 tiles", () => expect(fullBag()).toHaveLength(100));
});

describe("placement and scoring", () => {
  it("doubles the opening word", () => expect(evaluate(empty(), word("CAT", 7, 7))).toEqual({ words: ["CAT"], score: 10 }));
  it("scores a 7-tile play with a letter bonus", () =>
    // Q on a double letter: 20+1+1+1+1+10+4 = 38, doubled, plus 50.
    expect(evaluate(empty(), word("QUARTZY", 7, 3)).score).toBe(126));
  it("scores blanks as zero", () => expect(evaluate(empty(), word("cAT", 7, 7)).score).toBe(4));
  it("scores cross-words, counting bonuses in both directions", () => {
    // S at (7,10) is plain; SO runs down: CATS = 6, SO = 2.
    expect(evaluate(boardWith(word("CAT", 7, 7)), word("SO", 7, 10, true))).toEqual({ words: ["SO", "CATS"], score: 8 });
  });
  it("counts a letter bonus in both the main word and the cross-word", () => {
    const b = boardWith(word("HORN", 7, 7), word("FARM", 5, 9, true));
    // A lands on a triple letter: PASTE = 3+3+1+1+1 = 9, FARMA = 4+1+1+3+3 = 12.
    expect(evaluate(b, word("PASTE", 9, 8))).toEqual({ words: ["PASTE", "FARMA"], score: 21 });
  });
  it("does not reuse bonuses under existing tiles", () =>
    expect(evaluate(boardWith(word("CAT", 7, 7)), word("S", 7, 10)).score).toBe(6));
  it("finds words both ways for a single tile", () => {
    const b = boardWith(word("AT", 7, 7), word("T", 8, 7));
    expect(evaluate(b, word("A", 8, 8)).words.sort()).toEqual(["TA", "TA"].sort());
  });
  it("bridges existing tiles", () =>
    expect(evaluate(boardWith(word("A", 7, 7)), [...word("C", 7, 6), ...word("T", 7, 8)]).words).toEqual(["CAT"]));
  it("does not wrap across rows", () => {
    const b = boardWith(word("A", 0, 14), word("T", 1, 13));
    expect(evaluate(b, word("B", 1, 12)).words).toEqual(["BT"]);
  });
  it.each<[string, Board, Placement[], RegExp]>([
    ["off center", empty(), word("CAT", 0, 0), /center/],
    ["one-tile opening", empty(), word("A", 7, 7), /at least 2/],
    ["gap", empty(), [...word("C", 7, 7), ...word("T", 7, 9)], /gaps/],
    ["diagonal", empty(), [...word("C", 7, 7), ...word("T", 8, 8)], /one row/],
    ["disconnected", boardWith(word("CAT", 7, 7)), word("DOG", 0, 0), /connect/],
    ["occupied", boardWith(word("CAT", 7, 7)), word("A", 7, 7), /taken/],
    ["duplicate cell", empty(), [...word("C", 7, 7), ...word("T", 7, 7)], /taken/],
    ["bad cell", empty(), [{ cell: 999, letter: "A", blank: false }], /Invalid/],
    ["nothing", empty(), [], /at least one/],
  ])("rejects %s", (_n, b, p, message) => expect(() => evaluate(b, p)).toThrow(message));
});

describe("turns", () => {
  it("deals, draws, and passes the turn", () => {
    const g = play(game(["CATXXXX", "DOGXXXX"]), 0, word("CAT", 7, 7));
    expect(g.players[0].rack).toHaveLength(7);
    expect(g.bag).toHaveLength(83);
    expect([g.turn, g.players[0].score]).toEqual([1, 10]);
  });
  it("never modifies the input state", () => {
    const g = game(["CATXXXX", "DOGXXXX"]);
    const before = JSON.stringify(g);
    play(g, 0, word("CAT", 7, 7));
    expect(JSON.stringify(g)).toBe(before);
  });
  it("rejects acting out of turn, as a stranger, or without the tiles", () => {
    const g = game(["CATXXXX", "DOGXXXX"]);
    expect(() => play(g, 1, word("DOG", 7, 7))).toThrow(/turn/);
    expect(() => run(g, 9, { type: "pass" })).toThrow(/not playing/);
    expect(() => play(g, 0, word("DOG", 7, 7))).toThrow(/have those/);
    expect(() => play(g, 0, word("cAT", 7, 7))).toThrow(/have those/);
  });
  it("exchanges tiles and keeps the full set", () => {
    const start = newGame([{ id: "p0", name: "" }, { id: "p1", name: "" }], DEFAULT_SETTINGS, ctx());
    const who = start.players[0].id;
    const g = act(start, who, { type: "exchange", tiles: start.players[0].rack.slice(0, 3) }, ctx());
    expect(g.players[0].rack).toHaveLength(7);
    expect(allTiles(g)).toBe(allTiles(start));
  });
  it("needs 7 tiles in the bag to exchange", () =>
    expect(() => run(game(["CAT", "DOG"], {}, { bag: [..."ABCDEF"] }), 0, { type: "exchange", tiles: ["C"] })).toThrow(/at least 7/));
  it("can allow exchanging up to as many tiles as a low bag has", () => {
    const start = game(["CATXXXX", "DOG"], { lowBagExchange: true }, { bag: [..."EFG"] });
    const exchange = (g: GameState, tiles: string) => run(g, 0, { type: "exchange", tiles: [...tiles] });
    const g = exchange(start, "CAT");
    expect(g.players[0].rack.sort().join("")).toBe("EFGXXXX");
    expect(g.bag.sort().join("")).toBe("ACT");
    expect([g.turn, g.scoreless]).toEqual([1, 1]);
    expect(() => exchange(start, "CATX")).toThrow(/up to 3 tiles/);
    expect(() => exchange(start, "")).toThrow(/at least one/);
    expect(() => exchange({ ...start, bag: ["E"] }, "CA")).toThrow(/up to 1 tile /);
    expect(() => exchange({ ...start, bag: [] }, "C")).toThrow(/bag is empty/);
    expect(exchange({ ...start, bag: [..."ABCDEFG"] }, "CATXXXX").bag).toHaveLength(7);
  });
});

describe("challenges", () => {
  const phony = (s: Partial<Settings> = {}, racks = ["CTAXXXX", "DOGXXXX"]) => play(game(racks, s), 0, word("CTA", 7, 7));
  const valid = (s: Partial<Settings> = {}, racks = ["CATXXXX", "DOGXXXX"]) => play(game(racks, s), 0, word("CAT", 7, 7));

  it("undoes an invalid play and returns the drawn tiles", () => {
    const start = game(["CTAXXXX", "DOGXXXX"]);
    const g = run(play(start, 0, word("CTA", 7, 7)), 1, { type: "challenge" });
    expect(g.players[0].rack.sort().join("")).toBe("ACTXXXX");
    expect([g.players[0].score, g.bag.length, g.turn, g.pending]).toEqual([0, 86, 1, null]);
    expect(g.board.every((c) => !c)).toBe(true);
    expect(allTiles(g)).toBe(allTiles(start));
  });
  it("turns an undone blank back into a blank", () => {
    const g = run(phony2(), 1, { type: "challenge" });
    expect(g.players[0].rack).toContain("?");
    function phony2() { return play(game(["?TAXXXX", "DOGXXXX"]), 0, word("cTA", 7, 7)); }
  });
  it("double: a failed challenge loses the turn", () => {
    const g = run(valid(), 1, { type: "challenge" });
    expect([g.turn, g.players[0].score, g.scoreless]).toEqual([0, 10, 1]);
  });
  it("double, 3 players: the next player can't challenge the ruled play", () => {
    const g = run(valid({}, ["CATXXXX", "DOGXXXX", "DOGXXXX"]), 1, { type: "challenge" });
    expect(g.turn).toBe(2);
    expect(() => run(g, 2, { type: "challenge" })).toThrow(/no play/);
  });
  it("points: a failed challenge costs N but keeps the turn", () => {
    const g = run(valid({ challenge: "points", penaltyPoints: 7 }), 1, { type: "challenge" });
    expect([g.turn, g.players[1].score]).toEqual([1, -7]);
    expect(() => run(g, 1, { type: "challenge" })).toThrow(/no play/);
  });
  it("none: rejects invalid words and lets the player retry", () => {
    expect(() => phony({ challenge: "none" })).toThrow(/CTA/);
    expect(valid({ challenge: "none" }).pending).toBeNull();
  });
  it("shows definitions only if the ruleset allows it", () => {
    const definitions = (g: GameState) => run(g, 1, { type: "challenge" }).log.at(-1);
    expect(definitions(valid())).not.toHaveProperty("definitions");
    expect(definitions(valid({ showDefinitions: true }))).toMatchObject({ success: false, definitions: [{ word: "CAT", valid: true, text: "A small pet." }] });
    expect(definitions(phony({ showDefinitions: true }))).toMatchObject({ success: true, definitions: [{ word: "CTA", valid: false, text: null }] });
  });
  it("defines each word once, and says which were invalid", () => {
    // Adding S to CAT makes CATS (valid, no known definition), with SX down (invalid).
    const start = game(["SXXXXXX", "DOGXXXX"], { showDefinitions: true }, { board: boardWith(word("CAT", 7, 7)) });
    const g = run(play(start, 0, word("SX", 7, 10, true)), 1, { type: "challenge" });
    expect(g.log.at(-1)).toMatchObject({ definitions: [{ word: "SX", valid: false, text: null }, { word: "CATS", valid: true, text: null }] });
    const twice = game(["AXXXXXX", "DOGXXXX"], { showDefinitions: true }, { board: boardWith(word("AT", 7, 7), word("T", 8, 7)) });
    expect(run(play(twice, 0, word("A", 8, 8)), 1, { type: "challenge" }).log.at(-1)).toMatchObject({ definitions: [{ word: "TA", valid: true }] });
  });
  it("closes the window once the next player moves", () => {
    const g = run(phony(), 1, { type: "pass" });
    expect(() => run(g, 0, { type: "challenge" })).toThrow(/no play/);
  });
  it("keeps the window open after an illegal move", () => {
    const g = phony();
    expect(() => play(g, 1, word("DOG", 0, 0))).toThrow();
    expect(run(g, 1, { type: "challenge" }).players[0].score).toBe(0);
  });
  it("only lets the next player challenge", () =>
    expect(() => run(phony({}, ["CTAXXXX", "DOGXXXX", "DOGXXXX"]), 2, { type: "challenge" })).toThrow(/turn/));
});

describe("final play", () => {
  const last = (settings: Partial<Settings>, text: string, others = ["QZ"]) =>
    play(game([text, ...others], settings, { bag: [] }), 0, word(text, 7, 7));

  it("double: a valid one ends the game with double the opponent's rack", () => {
    const g = last({}, "CAT");
    expect(g.result).toMatchObject({ reason: "out", winners: [0] });
    expect(g.players.map((p) => p.score)).toEqual([50, 0]);
  });
  it("double: an invalid one costs the turn", () => {
    const g = last({}, "CTA");
    expect(g.result).toBeNull();
    expect([g.turn, g.players[0].score, g.players[0].rack.join(""), g.scoreless]).toEqual([1, 0, "CTA", 1]);
  });
  it("none: an invalid one is rejected", () => expect(() => last({ challenge: "none" }, "CTA")).toThrow(/CTA/));
  it("points: waits for accept or challenge", () => {
    const g = last({ challenge: "points" }, "CAT");
    expect([g.result, g.turn, g.pending?.final]).toEqual([null, 1, true]);
    expect(() => run(g, 1, { type: "pass" })).toThrow(/Accept or challenge/);
    expect(run(g, 1, { type: "accept" }).players.map((p) => p.score)).toEqual([50, 0]);
    expect(run(g, 1, { type: "challenge" }).players.map((p) => p.score)).toEqual([50, -5]);
  });
  it("points: a successful challenge continues the game", () => {
    const g = run(last({ challenge: "points" }, "CTA"), 1, { type: "challenge" });
    expect([g.result, g.turn, g.players[0].rack.join("")]).toEqual([null, 1, "CTA"]);
  });
  it("points: a per-move timeout accepts it", () => {
    const g = advanceClock(last({ challenge: "points", clock: "move" }, "CTA"), 10 * MIN);
    expect(g.result).toMatchObject({ reason: "out", winners: [0] });
  });
  it("points: resigning accepts it", () =>
    expect(run(last({ challenge: "points" }, "CTA"), 1, { type: "resign" }).result).toMatchObject({ reason: "out", winners: [0] }));
  it("3 players: others lose their racks and the player who went out gains them", () =>
    expect(last({}, "CAT", ["QZ", "A"]).players.map((p) => p.score)).toEqual([31, -20, -1]));
});

describe("clocks", () => {
  it("charges overtime per started minute", () => {
    let g = run(game(["CAT", "QZ"], {}, { bag: [] }), 0, { type: "pass" }, 26 * MIN + 1);
    g = run(g, 1, { type: "pass" }, 26 * MIN + 2);
    g = play(g, 0, word("CAT", 7, 7), 26 * MIN + 2);
    expect(g.result!.adjustments[0]).toEqual({ rack: 40, overtime: -20 });
  });
  it("forfeits at the cap, and only for the player whose turn it is", () => {
    const g = game(["CAT", "DOG"]);
    expect(nextClockEvent(g)).toBe(35 * MIN);
    expect(advanceClock(g, 35 * MIN - 1).result).toBeNull();
    expect(advanceClock(g, 35 * MIN).result).toMatchObject({ reason: "left", winners: [1] });
  });
  it("immediate loss at zero", () =>
    expect(advanceClock(game(["CAT", "DOG"], { overtime: "loss" }), 25 * MIN).result).toMatchObject({ winners: [1] }));
  it("a per-move timeout skips the turn and closes the challenge window", () => {
    const g = advanceClock(play(game(["CTAXXXX", "DOGXXXX"], { clock: "move" }), 0, word("CTA", 7, 7)), 130_000);
    expect([g.turn, g.pending, g.moveDeadline]).toEqual([0, null, 250_000]);
  });
  it("replays several missed timeouts and ends at the scoreless limit", () => {
    const g = advanceClock(game(["CAT", "DOG"], { clock: "move" }), 60 * MIN);
    expect(g.log.filter((l) => l.type === "timeout")).toHaveLength(6);
    expect(g.result?.reason).toBe("scoreless");
  });
  it("rejects a move sent after time ran out", () => {
    const g = game(["CAT", "DOG"], { clock: "move" });
    for (const now of [120_000, 129_999]) expect(() => run(g, 0, { type: "pass" }, now)).toThrow(/out of time/);
    expect(() => run(g, 0, { type: "pass" }, 130_000)).toThrow(/turn/);
    expect(run(g, 0, { type: "resign" }, 125_000).result?.winners).toEqual([1]);
  });
  it("gives opponents 10 seconds to add time once it runs out", () => {
    const g = game(["CAT", "DOG"], { clock: "move" });
    expect(nextClockEvent(g)).toBe(130_000);
    expect(advanceClock(g, 129_999).log).toEqual([]);
    expect(advanceClock(g, 130_000).log).toEqual([{ type: "timeout", player: 0 }]);
    expect(() => run(g, 1, { type: "extend" }, 130_000)).toThrow(/opponents/);
    // The player gets all of the added time, however late it was.
    const more = run(g, 1, { type: "extend" }, 129_000);
    expect(more.moveDeadline).toBe(189_000);
    expect(run(more, 0, { type: "pass" }, 188_999).turn).toBe(1);
  });
  it("pauses the total clock while opponents decide", () => {
    const g = game(["CAT", "DOG"], { clock: "both", overtime: "loss", totalMinutes: 3 });
    expect(advanceClock(g, 130_000).players[0].usedMs).toBe(120_000);
    const more = run(g, 1, { type: "extend" }, 128_000);
    expect(run(more, 0, { type: "pass" }, 138_000).players[0].usedMs).toBe(130_000);
    expect(nextClockEvent(more)).toBe(188_000);
    expect(advanceClock(more, 188_000).log).toEqual([{ type: "forfeit", player: 0 }]);
  });
  it("can't forfeit on the total clock while it's paused", () => {
    const g = game(["CAT", "DOG"], { clock: "both", overtime: "loss", totalMinutes: 2, moveSeconds: 115 });
    expect(nextClockEvent(g)).toBe(125_000);
    expect(advanceClock(g, 125_000).log).toEqual([{ type: "timeout", player: 0 }]);
    const even = game(["CAT", "DOG"], { clock: "both", overtime: "loss", totalMinutes: 2 });
    expect(advanceClock(even, 120_000).log).toEqual([{ type: "forfeit", player: 0 }]);
  });
  it("opponents can extend repeatedly; the current player can't", () => {
    let g = game(["CAT", "DOG"], { clock: "both" });
    expect(() => run(g, 0, { type: "extend" })).toThrow(/opponents/);
    g = run(run(g, 1, { type: "extend" }), 1, { type: "extend" });
    expect(g.moveDeadline).toBe(240_000);
    expect(() => run(game(["CAT", "DOG"]), 1, { type: "extend" })).toThrow(/no per-move/);
  });
});

describe("ending", () => {
  it("ends after 6 scoreless turns and subtracts racks", () => {
    let g = game(["CAT", "QZ"]);
    for (let i = 0; i < 6; i++) g = run(g, i % 2, { type: "pass" });
    expect(g.result).toMatchObject({ reason: "scoreless", winners: [0] });
    expect(g.players.map((p) => p.score)).toEqual([-5, -20]);
  });
  it("counts an undone play as scoreless without resetting the run", () => {
    let g = game(["CTAXXXX", "DOGXXXX"], {}, { scoreless: 4 });
    g = play(g, 0, word("CTA", 7, 7));
    expect(g.scoreless).toBe(0);
    expect(run(g, 1, { type: "challenge" }).scoreless).toBe(5);
  });
  it("2 players: resigning loses regardless of score, even off turn", () => {
    const g = game(["CAT", "DOG"]);
    g.players[1].score = 100;
    expect(run(g, 1, { type: "resign" }).result).toMatchObject({ winners: [0], ranking: [0, 1] });
  });
  it("3 players: the rest play on, skipping whoever left", () => {
    let g = run(game(["CAT", "DOG", "AT"]), 0, { type: "resign" });
    expect([g.result, g.turn]).toEqual([null, 1]);
    g = run(run(g, 1, { type: "pass" }), 2, { type: "pass" });
    expect(g.turn).toBe(1);
  });
  it("shares ties", () => {
    let g = game(["A", "E"]);
    for (let i = 0; i < 6; i++) g = run(g, i % 2, { type: "pass" });
    expect(g.result!.winners).toEqual([0, 1]);
  });
});

describe("views and settings", () => {
  it("hides other racks and the bag until the end", () => {
    const g = game(["CAT", "QZJ"]);
    const v = viewFor(g, "p0");
    expect(v.rack).toEqual(["C", "A", "T"]);
    expect(v.players[1].rack).toBeNull();
    expect(v).not.toHaveProperty("bag");
    const pending = viewFor(play(game(["CATXXXX", "DOGXXXX"]), 0, word("CAT", 7, 7)), "p1").pending;
    expect(pending).not.toHaveProperty("drawn");
  });
  it("works out unseen tiles, including the opponent's rack once the bag is empty", () => {
    let g = newGame([{ id: "p0", name: "" }, { id: "p1", name: "" }], DEFAULT_SETTINGS, ctx());
    const [me, them] = g.players;
    const start = viewFor(g, me.id);
    expect(unseenTiles(start.board, start.rack).sort()).toEqual([...g.bag, ...them.rack].sort());
    // Put a blank and the rest of the bag on the board.
    g = { ...g, bag: [], board: empty().map((_, i) => (g.bag[i] ? { letter: g.bag[i] === "?" ? "E" : g.bag[i], blank: g.bag[i] === "?" } : null)) };
    const end = viewFor(g, me.id);
    expect(unseenTiles(end.board, end.rack).sort()).toEqual([...them.rack].sort());
  });
  it("fills in settings missing from older saved rulesets", () => {
    const { showOpponentTiles: _, showDefinitions: _d, lowBagExchange: _e, ...old } = DEFAULT_SETTINGS;
    expect(parseSettings(upgradeSettings(old))).toEqual(DEFAULT_SETTINGS);
  });
  it("accepts the built-ins and rejects bad input", () => {
    for (const r of BUILT_IN_RULESETS) expect(parseSettings(r.settings)).toEqual(r.settings);
    expect(parseSettings({ ...DEFAULT_SETTINGS, penaltyPoints: 51 })).toMatch(/penaltyPoints/);
    expect(parseSettings({ ...DEFAULT_SETTINGS, clock: "none" })).toMatch(/clock/);
    expect(parseSettings({ ...DEFAULT_SETTINGS, lowBagExchange: "yes" })).toMatch(/exchange/);
    expect(parseSettings({ ...DEFAULT_SETTINGS, showDefinitions: 1 })).toMatch(/definitions/);
    expect(parseSettings(null)).toMatch(/missing/);
  });
});
