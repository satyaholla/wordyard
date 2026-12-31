import { describe, expect, it } from "vitest";
import { act, advanceClock, newGame, nextClockEvent, type Action, type GameState, type LogEntry } from "../src/shared/engine";
import { FileError, readGame, writeGame } from "../src/shared/gamefile";
import { evaluate, type Placement } from "../src/shared/placement";
import { DEFAULT_SETTINGS, type Settings } from "../src/shared/settings";
import notation from "../NOTATION.md?raw";

const names = ["Ann", "Bo, Jr: 2", "Zoë", "Player 4"];
const save = (g: GameState) =>
  writeGame({ settings: g.settings, date: "2026-12-30", players: g.players.map((p) => p.name), history: g.history!, log: g.log });

/** Plays a whole game of random moves, with about half of all words counted as invalid. */
function randomGame(seed: number, settings: Partial<Settings>, count: number): GameState {
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  const isWord = (w: string) => [...w].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 2 === 0;
  let g = newGame(names.slice(0, count).map((name, i) => ({ id: `${i}`, name })), { ...DEFAULT_SETTINGS, ...settings }, { now: 1_000_000, random });
  let now = 1_000_000;
  const placements = (rack: string[]): Placement[] | null => {
    for (let tries = 0; tries < 400; tries++) {
      const by = random(2) ? 1 : 15;
      let cell = g.board.every((c) => !c) ? 112 : random(225);
      const tiles = [...rack].sort(() => random(3) - 1).slice(0, !g.bag.length && random(2) ? rack.length : 1 + random(rack.length));
      const out: Placement[] = [];
      for (const t of tiles) {
        while (g.board[cell]) cell += by;
        out.push({ cell, letter: t === "?" ? "E" : t, blank: t === "?" });
        cell += by;
      }
      try { evaluate(g.board, out); return out; } catch { /* Try another. */ }
    }
    return null;
  };
  while (!g.result) {
    const player = g.players[g.turn];
    now += random(90_000);
    const roll = random(20);
    const placed = placements(player.rack);
    const action: Action = g.pending?.final ? { type: random(2) ? "accept" : "challenge" }
      : g.pending && roll < 6 ? { type: "challenge" }
      : roll === 6 ? { type: "pass" }
      : roll < 9 && g.bag.length ? { type: "exchange", tiles: player.rack.slice(0, 1 + random(Math.min(g.bag.length, player.rack.length))) }
      : placed ? { type: "play", placements: placed } : { type: "pass" };
    // Occasionally someone resigns, sometimes when it isn't their turn.
    const quits = random(120) === 0;
    const who = quits ? g.players[random(count)] : player;
    try {
      g = act(g, who.id, quits ? { type: "resign" } : action, { now, random, isWord, define: () => null });
    } catch {
      // Time ran out first, or the move wasn't allowed after all.
      g = advanceClock(g, now);
      if (!g.result) g = act(g, g.players[g.turn].id, { type: "resign" }, { now, random, isWord, define: () => null });
    }
    if (!g.result && random(15) === 0) { now = Math.max(now, nextClockEvent(g)!); g = advanceClock(g, now); }
  }
  return g;
}

/** What the file promises to keep. Clocks are rounded up to the second, and which words were invalid isn't recorded. */
const kept = (g: GameState) => ({
  log: g.log.map((e) => { const { definitions: _, ...rest } = e as LogEntry & { definitions?: unknown }; return rest; }),
  history: g.history!.map((m) => ({ ...m, usedMs: m.usedMs.map((ms) => Math.ceil(ms / 1000) * 1000) })),
  result: g.result,
});

describe("game files", () => {
  const seen = new Set<string>();
  it.each<[string, Partial<Settings>, number]>([
    ["double challenge", { showDefinitions: true }, 2],
    ["double challenge, 4 players", { lowBagExchange: true, clock: "both" }, 4],
    ["point penalty", { challenge: "points", penaltyPoints: 7, overtime: "loss", lowBagExchange: true }, 2],
    ["point penalty, 3 players", { challenge: "points", clock: "move", showDefinitions: true }, 3],
    ["overtime", { totalMinutes: 5, overtimePoints: 3, overtimeCapMinutes: 60 }, 2],
  ])("saves and reads back whole games: %s", (_name, settings, count) => {
    for (let seed = 1; seed <= 40; seed++) {
      const g = randomGame(seed * 7919, settings, count);
      const text = save(g);
      const read = readGame(text);
      expect(kept(read.game), text).toEqual(kept(g));
      expect(save(read.game)).toBe(text);
      expect(read.date).toBe("2026-12-30");
      for (const e of g.log) seen.add(e.type === "challenge" ? `challenge ${e.success}` : e.type);
      if (g.result!.adjustments.some((a) => a.overtime)) seen.add("overtime");
    }
  });
  it("tried every kind of move", () =>
    expect([...seen].sort()).toEqual(["accept", "challenge false", "challenge true", "exchange", "final-invalid", "forfeit", "overtime", "pass", "play", "resigned", "timeout"]));

  const file = `Wordyard game, version 1
Date: 2026-12-30
Dictionary: ENABLE
Challenges: double
Clock: 25 min, 10 points per min over, max 10 min over
Player 1: Ann, CATXVV?
Player 2: Bob, SOEEIIU

1 8H CAT +10, drew AAB @0:12
2 K8 SO +8, drew NN @0:30
1 challenge failed @0:20
2 exchange EE, drew RT
1 resign

Final scores: 10, 8
`;

  it("can be written by hand", () => {
    const { game, settings } = readGame(file.replaceAll("\n", "\r\n"));
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, wordList: "enable" });
    expect(game.players.map((p) => [p.name, p.score, p.rack.join("")])).toEqual([["Ann", 10, "XVV?AAB"], ["Bob", 8, "IIUNNRT"]]);
    expect(game.log[1]).toMatchObject({ words: ["SO", "CATS"] });
    expect(game.result).toMatchObject({ reason: "left", winners: [1] });
  });
  it("matches the example in NOTATION.md", () => {
    const example = notation.split("\n").filter((l) => l.startsWith("    ") || !l).join("\n").replace(/^ {4}/gm, "").trim();
    const { game } = readGame(example);
    expect(game.log).toHaveLength(6);
    expect(save(game).replace(/\n+/g, "\n").trim()).toBe(example.replace(/\n+/g, "\n"));
  });
  it("marks tiles that were already on the board, and blanks", () => {
    const g = readGame(file.replace("1 resign", "1 J7 A(T)e +3, drew AE\n2 resign").replace("Final scores: 10, 8\n", "")).game;
    expect(save(g)).toContain("\n1 J7 A(T)e +3, drew AE\n");
  });
  it.each<[string, string, string, RegExp]>([
    ["something else", "Wordyard game, version 1", "Dear diary", /isn't a Wordyard game/],
    ["another version", "version 1", "version 2", /different version/],
    ["an unknown dictionary", "ENABLE", "TWL06", /doesn't know the dictionary "TWL06"/],
    ["bad rules", "25 min", "999 min", /totalMinutes/],
    ["no clock", "Clock: 25 min", "Clock: none", /clock/],
    ["too many of a tile", "CATXVV?", "CATXVVV", /starting tiles/],
    ["a wrong score", "+10", "+11", /line 9, .*worth 10/],
    ["tiles they don't have", "CAT +10", "DOG +10", /line 9, .*don't have those/],
    ["tiles that aren't left", "drew NN", "drew XX", /line 10, .*weren't in the bag/],
    ["too few tiles drawn", "drew NN", "drew N", /wrong number/],
    ["playing out of turn", "2 K8", "1 K8", /line 10, .*not your turn/],
    ["a word off the board", "8H CAT", "8N CAT", /doesn't fit/],
    ["brackets around nothing", "K8 SO", "K8 S(O)", /no O on the board/],
    ["nonsense", "1 challenge failed", "1 constructor", /can't be read/],
    ["a player who isn't there", "1 resign", "7 resign", /can't be read/],
    ["an early end", "1 resign\n", "", /isn't finished/],
    ["moves after the end", "1 resign\n", "1 resign\n2 pass\n", /game is over/],
    ["wrong final scores", "scores: 10, 8", "scores: 10, 9", /scores come to 10, 8/],
  ])("rejects %s", (_name, from, to, message) => {
    expect(file).toContain(from);
    const read = () => readGame(file.replace(from, to));
    expect(read).toThrow(FileError);
    expect(read).toThrow(message);
  });
});
