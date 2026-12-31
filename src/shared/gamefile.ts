// Finished games as small text files. NOTATION.md describes the format.
// Reading one plays its moves through the real rules, so the scores, positions, and result are always worked out here.
import { fullBag, SIZE } from "./board";
import { newGame, step, type Context, type GameState, type LogEntry, type Move } from "./engine";
import { RuleError, type Board, type Placement } from "./placement";
import { readBoard, snapshot, type Moment } from "./replay";
import { DEFAULT_SETTINGS, parseSettings, WORD_LISTS, type Settings, type WordListId } from "./settings";

const TITLE = "Wordyard game, version 1";
/** Far more than a real game needs. */
export const MAX_FILE_LENGTH = 50_000;

export interface SavedGame { settings: Settings; date: string; players: string[]; history: Moment[]; log: LogEntry[] }

/** The file isn't a game, or something in it isn't possible. The message is shown to the player. */
export class FileError extends Error {}

export function writeGame({ settings: s, date, players, history, log }: SavedGame): string {
  const clock = [
    ...(s.clock !== "move" ? [`${s.totalMinutes} min`] : []),
    ...(s.clock !== "move" && s.overtime === "points" ? [`${s.overtimePoints} points per min over`, `max ${s.overtimeCapMinutes} min over`] : []),
    ...(s.clock !== "total" ? [`${s.moveSeconds} sec per move`] : []),
  ];
  const options = [...(s.showDefinitions ? ["definitions"] : []), ...(s.lowBagExchange ? ["low-bag exchanges"] : [])];
  return [
    TITLE,
    `Date: ${date}`,
    `Dictionary: ${WORD_LISTS[s.wordList]}`,
    `Challenges: ${s.challenge === "points" ? `${s.penaltyPoints} points` : s.challenge}`,
    `Clock: ${clock.join(", ")}`,
    ...(options.length ? [`Options: ${options.join(", ")}`] : []),
    ...players.map((name, i) => `Player ${i + 1}: ${name.replace(/\s+/g, " ")}, ${history[0].racks[i]}`),
    "",
    ...log.map((entry, i) => {
      const from = history[i], to = history[i + 1];
      // Only the clock of the player whose turn it was can change.
      const time = to.usedMs.map(writeTime).find((t, p) => t !== writeTime(from.usedMs[p]));
      return `${entry.player + 1} ${writeMove(entry, from, to)}${time ? ` @${time}` : ""}`;
    }),
    "",
    `Final scores: ${history.at(-1)!.scores.join(", ")}`,
    "",
  ].join("\n");
}

function writeMove(entry: LogEntry, from: Moment, to: Moment): string {
  const rack = [...from.racks[entry.player]];
  // New tiles always go at the end of the rack.
  const drew = (used: number) => {
    const drawn = to.racks[entry.player].slice(rack.length - used);
    return drawn && `, drew ${drawn}`;
  };
  switch (entry.type) {
    case "play": {
      const board = readBoard(to.board);
      const placed = board.flatMap((_, cell) => (from.board[cell] === "." && board[cell] ? [cell] : []));
      return `${writePlay(board, placed)} +${entry.score}${drew(placed.length)}`;
    }
    case "final-invalid": {
      const board = readBoard(from.board);
      for (const p of entry.placements) board[p.cell] = p;
      return `${writePlay(board, entry.placements.map((p) => p.cell))} invalid`;
    }
    case "exchange": {
      const returned = [...rack];
      for (const t of to.racks[entry.player].slice(0, rack.length - entry.count)) returned.splice(returned.indexOf(t), 1);
      return `exchange ${returned.join("")}${drew(entry.count)}`;
    }
    case "challenge": return entry.success ? "challenge won" : "challenge failed";
    case "resigned": return "resign";
    case "pass": case "timeout": case "forfeit": case "accept": return entry.type;
  }
}

/** Such as "8D Z(OE)A": where the word starts, then its letters. Tiles that were already there are in brackets. */
function writePlay(board: Board, placed: number[]): string {
  const cells = [...placed].sort((a, b) => a - b);
  const row = (c: number) => Math.floor(c / SIZE), col = (c: number) => c % SIZE;
  const across = cells.length > 1 ? row(cells[0]) === row(cells[1])
    : (col(cells[0]) > 0 && !!board[cells[0] - 1]) || (col(cells[0]) < SIZE - 1 && !!board[cells[0] + 1]);
  const by = across ? 1 : SIZE;
  const inLine = (c: number) => c >= 0 && c < SIZE * SIZE && (!across || row(c) === row(cells[0]));
  let start = cells[0];
  while (inLine(start - by) && board[start - by]) start -= by;
  let word = "";
  for (let c = start, tile; inLine(c) && (tile = board[c]); c += by) {
    const letter = tile.blank ? tile.letter.toLowerCase() : tile.letter;
    word += cells.includes(c) ? letter : `(${letter})`;
  }
  const column = String.fromCharCode(65 + col(start));
  return `${across ? `${row(start) + 1}${column}` : `${column}${row(start) + 1}`} ${word.replaceAll(")(", "")}`;
}

function readPlay(board: Board, square: string, word: string): Placement[] {
  const across = /^\d/.test(square);
  const row = Number(square.match(/\d+/)![0]) - 1;
  const col = square.match(/[A-O]/)![0].charCodeAt(0) - 65;
  const placements: Placement[] = [];
  let there = false, along = 0;
  for (const ch of word) {
    if (ch === "(" || ch === ")") { there = ch === "("; continue; }
    const r = across ? row : row + along, c = across ? col + along : col;
    if (row < 0 || r >= SIZE || c >= SIZE) throw new RuleError("The word doesn't fit on the board.");
    const cell = r * SIZE + c;
    const letter = ch.toUpperCase();
    if (!there) placements.push({ cell, letter, blank: ch !== letter });
    else if (board[cell]?.letter !== letter) throw new RuleError(`There's no ${letter} on the board there.`);
    along++;
  }
  return placements;
}

/** Whole seconds, rounded up. Overtime is charged by the started minute, so this never changes the penalty. */
const writeTime = (ms: number) => {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

/** Rebuilds a game. Throws FileError if the file can't be read. */
export function readGame(text: string): { settings: Settings; date: string; game: GameState } {
  const lines = text.split(/\r?\n/).map((line, i) => ({ line: line.trim(), number: i + 1 })).filter(({ line }) => line);
  if (text.length > MAX_FILE_LENGTH || !lines[0]?.line.startsWith("Wordyard game")) throw new FileError("This isn't a Wordyard game file.");
  if (lines[0].line !== TITLE) throw new FileError("This file is from a different version of Wordyard.");

  const firstMove = lines.findIndex(({ line }) => /^\d /.test(line));
  const header = lines.slice(1, firstMove < 0 ? undefined : firstMove).map(({ line }) => line);
  const field = (name: string) => header.find((l) => l.startsWith(`${name}: `))?.slice(name.length + 2) ?? "";
  const settings = readSettings(field);
  const date = field("Date");
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw new FileError("The file's date is missing or isn't valid.");
  const players = header.flatMap((l) => { const m = l.match(/^Player \d: (.{1,40}), ([A-Z?]{7})$/); return m ? [{ name: m[1], rack: [...m[2]] }] : []; });
  if (players.length < 2 || players.length > 4) throw new FileError("The file needs 2 to 4 players, each with 7 starting tiles.");

  // Keeps the players in the order they're listed. The tiles come from the file instead of being drawn.
  const game = newGame(players.map(({ name }, i) => ({ id: `p${i}`, name })), settings, { now: 0, random: (n) => n - 1 });
  game.bag = fullBag();
  players.forEach(({ rack }, i) => {
    takeFromBag(game, rack, () => new FileError("The players' starting tiles aren't possible."));
    game.players[i].rack = game.bag.splice(0, rack.length);
  });
  game.history = [snapshot(game)];

  let now = 0;
  for (const { line, number } of firstMove < 0 ? [] : lines.slice(firstMove)) {
    try {
      const scores = line.match(/^Final scores: ([-\d, ]+)$/)?.[1];
      if (scores === undefined) readMove(game, line, ++now);
      else if (scores !== game.players.map((p) => p.score).join(", ")) throw new RuleError(`The scores come to ${game.players.map((p) => p.score).join(", ")}.`);
    } catch (e) {
      if (!(e instanceof RuleError)) throw e;
      throw new FileError(`There's a problem on line ${number}, "${line.slice(0, 80)}". ${e.message}`);
    }
  }
  if (!game.result) throw new FileError("This game isn't finished, or the end of the file is missing.");
  return { settings, date, game };
}

function readSettings(field: (name: string) => string): Settings {
  const dictionary = field("Dictionary");
  const wordList = (Object.keys(WORD_LISTS) as WordListId[]).find((id) => WORD_LISTS[id] === dictionary);
  if (!wordList) throw new FileError(dictionary ? `Wordyard doesn't know the dictionary "${dictionary.slice(0, 40)}".` : "The file doesn't say which dictionary was used.");
  const clock = field("Clock");
  const amount = (pattern: RegExp) => { const m = clock.match(pattern); return m ? Number(m[1]) : undefined; };
  const totalMinutes = amount(/^(\d+) min(?:,|$)/), moveSeconds = amount(/(\d+) sec per move$/), overtimePoints = amount(/(\d+) points per min over/);
  if (totalMinutes === undefined && moveSeconds === undefined) throw new FileError("The file's clock is missing or isn't valid.");
  const penalty = field("Challenges").match(/^(\d+) points$/)?.[1];
  const options = field("Options").split(", ");
  const settings = parseSettings({
    ...DEFAULT_SETTINGS,
    wordList,
    clock: moveSeconds === undefined ? "total" : totalMinutes === undefined ? "move" : "both",
    totalMinutes: totalMinutes ?? DEFAULT_SETTINGS.totalMinutes,
    moveSeconds: moveSeconds ?? DEFAULT_SETTINGS.moveSeconds,
    overtime: totalMinutes !== undefined && overtimePoints === undefined ? "loss" : "points",
    overtimePoints: overtimePoints ?? DEFAULT_SETTINGS.overtimePoints,
    overtimeCapMinutes: amount(/max (\d+) min over/) ?? DEFAULT_SETTINGS.overtimeCapMinutes,
    challenge: penalty ? "points" : field("Challenges"),
    penaltyPoints: penalty ? Number(penalty) : DEFAULT_SETTINGS.penaltyPoints,
    showDefinitions: options.includes("definitions"),
    lowBagExchange: options.includes("low-bag exchanges"),
  } satisfies Record<keyof Settings, unknown>);
  if (typeof settings === "string") throw new FileError(`The file's rules aren't valid. ${settings}`);
  return settings;
}

const MOVES: Record<string, Move> = {
  pass: { type: "pass" }, accept: { type: "accept" }, resign: { type: "resign" }, timeout: { type: "timeout" }, forfeit: { type: "forfeit" },
  "challenge won": { type: "challenge" }, "challenge failed": { type: "challenge" },
};

function readMove(g: GameState, line: string, now: number) {
  const [, number, move, , drawn = "", minutes, seconds] = line.match(/^(\d) (.+?)(, drew ([A-Z?]+))?(?: @(\d+):(\d\d))?$/) ?? [];
  const player = g.players[Number(number) - 1];
  if (!player) throw new RuleError("This line can't be read.");
  // Time comes from the file, so none passes while the move is made.
  g.turnStartedAt = now;
  if (minutes) g.players[g.turn].usedMs = (Number(minutes) * 60 + Number(seconds)) * 1000;
  if (drawn) takeFromBag(g, [...drawn], () => new RuleError("Those tiles weren't in the bag."));

  // Whether words were valid is up to the file too, since dictionaries change.
  let valid = true;
  const context = (): Context => ({ now, random: (n) => n - 1, isWord: () => valid, define: () => null });
  const [, square, word, score] = move.match(/^(\d{1,2}[A-O]|[A-O]\d{1,2}) ([A-Za-z()]+) (?:\+(\d+)|invalid)$/) ?? [];
  const exchanged = move.match(/^exchange ([A-Z?]+)$/)?.[1];
  const other = Object.hasOwn(MOVES, move) ? MOVES[move] : null;

  const bagBefore = g.bag.length;
  if (square) {
    const placements = readPlay(g.board, square, word);
    valid = score !== undefined;
    step(g, player.id, { type: "play", placements }, context());
    const entry = g.log.at(-1)!;
    if (valid ? entry.type !== "play" : entry.type !== "final-invalid") throw new RuleError("Only a final play in double challenge can be marked invalid.");
    if (entry.type === "play" && entry.score !== Number(score)) throw new RuleError(`This play is worth ${entry.score}.`);
    if (valid && drawn.length !== Math.min(placements.length, bagBefore)) throw new RuleError("The wrong number of tiles were drawn.");
  } else if (exchanged) {
    if (drawn.length !== exchanged.length) throw new RuleError("The wrong number of tiles were drawn.");
    step(g, player.id, { type: "exchange", tiles: [...exchanged] }, context());
  } else if (other && !drawn) {
    valid = move !== "challenge won";
    step(g, player.id, other, context());
  } else throw new RuleError("This line can't be read.");
}

/** Moves these tiles to the front of the bag, so they're the next ones drawn. */
function takeFromBag(g: GameState, tiles: string[], error: () => Error) {
  for (const t of tiles) {
    const i = g.bag.indexOf(t);
    if (i < 0) throw error();
    g.bag.splice(i, 1);
  }
  g.bag.unshift(...tiles);
}
