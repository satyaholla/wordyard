// The rules in RULES.md, as pure functions: no I/O, no real clock, no global randomness.
import { fullBag, RACK_SIZE, rackValue, SIZE } from "./board";
import { evaluate, RuleError, type Board, type Placement } from "./placement";
import { snapshot, type Moment } from "./replay";
import { exchangeLimit, RESCUE_SECONDS, type Settings } from "./settings";

export interface Player {
  id: string;
  name: string;
  rack: string[];
  score: number;
  /** Total clock used in finished turns. The current turn is counted from turnStartedAt. */
  usedMs: number;
  left: null | { how: "resigned" | "time"; at: number };
}

/** The latest play, while it can still be challenged. */
export interface Pending {
  player: number;
  placements: Placement[];
  drawn: string[];
  words: string[];
  score: number;
  final: boolean;
  scorelessBefore: number;
}

/** A word from a challenged play. `text` is null if it's invalid, or valid but without a known definition. */
export interface Definition { word: string; valid: boolean; text: string | null }

export type LogEntry =
  | { type: "play"; player: number; words: string[]; score: number }
  | { type: "exchange"; player: number; count: number }
  | { type: "pass" | "timeout" | "resigned" | "forfeit" | "accept"; player: number }
  | { type: "final-invalid"; player: number; words: string[]; placements: Placement[] }
  | { type: "challenge"; player: number; target: number; success: boolean; penalty: number; definitions?: Definition[] };

export interface Result {
  reason: "out" | "scoreless" | "left";
  /** Player indexes, best first. */
  ranking: number[];
  winners: number[];
  adjustments: { rack: number; overtime: number }[];
}

export interface GameState {
  settings: Settings;
  players: Player[];
  bag: string[];
  board: Board;
  turn: number;
  turnStartedAt: number;
  /** When time for this move runs out. Opponents then have RESCUE_SECONDS to add more, with the total clock paused. */
  moveDeadline: number | null;
  pending: Pending | null;
  scoreless: number;
  lastPlay: number[];
  log: LogEntry[];
  /** The position at the start, then after each log entry. Missing from games started before replays were added. */
  history?: Moment[];
  result: Result | null;
}

export type Action =
  | { type: "play"; placements: Placement[] }
  | { type: "exchange"; tiles: string[] }
  | { type: "pass" | "challenge" | "accept" | "resign" | "extend" };

/** Anything that adds to the log. Running out of time isn't a player's choice, so it isn't an Action. */
export type Move = Action | { type: "timeout" } | { type: "forfeit" };

export interface Context {
  now: number;
  isWord: (word: string) => boolean;
  /** A valid word's meaning, if known. */
  define: (word: string) => string | null;
  /** Uniform integer in [0, n). */
  random: (n: number) => number;
}

export function newGame(players: { id: string; name: string }[], settings: Settings, ctx: Pick<Context, "now" | "random">): GameState {
  const bag = shuffle(fullBag(), ctx.random);
  const g: GameState = {
    settings,
    players: shuffle([...players], ctx.random).map((p) => ({
      id: p.id, name: p.name, rack: bag.splice(0, RACK_SIZE), score: 0, usedMs: 0, left: null,
    })),
    bag,
    board: Array(SIZE * SIZE).fill(null),
    turn: 0,
    turnStartedAt: ctx.now,
    moveDeadline: null,
    pending: null,
    scoreless: 0,
    lastPlay: [],
    log: [],
    history: [],
    result: null,
  };
  startTurn(g, 0, ctx.now);
  record(g);
  return g;
}

/** Returns the new state, or throws RuleError. The input is never modified. */
export function act(state: GameState, playerId: string, action: Action, ctx: Context): GameState {
  const g = advanceClock(state, ctx.now);
  step(g, playerId, action, ctx);
  return g;
}

/** Makes one move without checking the clock first. Changes `g`, so apart from rebuilding saved games, use `act`. */
export function step(g: GameState, playerId: string, move: Move, ctx: Context) {
  if (move.type !== "timeout" && move.type !== "forfeit") apply(g, playerId, move, ctx);
  else if (g.result || g.players[g.turn].id !== playerId) throw new RuleError("It's not your turn.");
  else runOut(g, move.type, ctx.now);
  record(g);
}

function apply(g: GameState, playerId: string, action: Action, ctx: Context) {
  if (g.result) throw new RuleError("The game is over.");
  const me = g.players.findIndex((p) => p.id === playerId);
  if (me < 0 || g.players[me].left) throw new RuleError("You're not playing in this game.");

  if (action.type === "resign") {
    g.log.push({ type: "resigned", player: me });
    leave(g, me, "resigned", ctx.now);
    return;
  }
  if (action.type === "extend") {
    if (me === g.turn) throw new RuleError("Only opponents can add time.");
    if (g.moveDeadline === null) throw new RuleError("This game has no per-move clock.");
    const late = Math.max(0, ctx.now - g.moveDeadline);
    g.turnStartedAt += late;
    g.moveDeadline += late + g.settings.extensionSeconds * 1000;
    return;
  }

  if (me !== g.turn) throw new RuleError("It's not your turn.");
  if (g.moveDeadline !== null && ctx.now >= g.moveDeadline) throw new RuleError("You're out of time for this move.");
  if (action.type === "challenge") return challenge(g, me, ctx);
  if (action.type === "accept") {
    if (!g.pending?.final) throw new RuleError("There's nothing to accept.");
    g.log.push({ type: "accept", player: me });
    finish(g, "out", ctx.now, g.pending.player);
    return;
  }
  if (g.pending?.final) throw new RuleError("Accept or challenge the final play first.");

  const player = g.players[me];
  switch (action.type) {
    case "play":
      return play(g, me, action.placements, ctx);
    case "exchange": {
      const limit = exchangeLimit(g.settings, g.bag.length);
      if (!limit) throw new RuleError(g.settings.lowBagExchange ? "The bag is empty." : `Exchanging needs at least ${RACK_SIZE} tiles in the bag.`);
      if (action.tiles.length < 1) throw new RuleError("Choose at least one tile to exchange.");
      if (action.tiles.length > limit) throw new RuleError(`You can exchange up to ${limit} ${limit === 1 ? "tile" : "tiles"} right now.`);
      player.rack = without(player.rack, action.tiles);
      player.rack.push(...g.bag.splice(0, action.tiles.length));
      g.bag = shuffle([...g.bag, ...action.tiles], ctx.random);
      g.log.push({ type: "exchange", player: me, count: action.tiles.length });
      break;
    }
    case "pass":
      g.log.push({ type: "pass", player: me });
      break;
  }
  g.pending = null;
  endTurn(g, ctx.now, true);
}

function play(g: GameState, me: number, placements: Placement[], ctx: Context) {
  const { settings } = g;
  const player = g.players[me];
  const { words, score } = evaluate(g.board, placements);
  const rack = without(player.rack, placements.map((p) => (p.blank ? "?" : p.letter)));
  const final = g.bag.length === 0 && rack.length === 0;
  const invalid = words.filter((w) => !ctx.isWord(w));

  if (settings.challenge === "none" && invalid.length)
    throw new RuleError(`Not in the word list: ${invalid.join(", ")}.`);

  if (settings.challenge === "double" && final && invalid.length) {
    g.log.push({ type: "final-invalid", player: me, words, placements });
    g.pending = null;
    endTurn(g, ctx.now, true);
    return;
  }

  const scorelessBefore = g.scoreless;
  const drawn = g.bag.splice(0, placements.length);
  player.rack = [...rack, ...drawn];
  player.score += score;
  for (const p of placements) g.board[p.cell] = { letter: p.letter, blank: p.blank };
  g.lastPlay = placements.map((p) => p.cell);
  g.log.push({ type: "play", player: me, words, score });

  if (final && settings.challenge !== "points") {
    g.pending = null;
    finish(g, "out", ctx.now, me);
    return;
  }
  g.pending = settings.challenge === "none" ? null : { player: me, placements, drawn, words, score, final, scorelessBefore };
  endTurn(g, ctx.now, false);
}

function challenge(g: GameState, me: number, ctx: Context) {
  const p = g.pending;
  if (!p) throw new RuleError("There's no play to challenge.");
  g.pending = null;
  const success = p.words.some((w) => !ctx.isWord(w));
  const penalty = !success && g.settings.challenge === "points" ? g.settings.penaltyPoints : 0;
  const definitions = g.settings.showDefinitions ? [...new Set(p.words)].map((word): Definition => {
    const valid = ctx.isWord(word);
    return { word, valid, text: valid ? ctx.define(word) : null };
  }) : undefined;
  g.log.push({ type: "challenge", player: me, target: p.player, success, penalty, ...(definitions && { definitions }) });

  if (success) {
    const target = g.players[p.player];
    target.rack = [...without(target.rack, p.drawn), ...p.placements.map((t) => (t.blank ? "?" : t.letter))];
    target.score -= p.score;
    g.bag = shuffle([...g.bag, ...p.drawn], ctx.random);
    for (const t of p.placements) g.board[t.cell] = null;
    g.lastPlay = [];
    // The undone play counts as scoreless. The challenger's own turn carries on.
    g.scoreless = p.scorelessBefore + 1;
    if (tooManyScoreless(g)) finish(g, "scoreless", ctx.now);
    return;
  }

  g.players[me].score -= penalty;
  if (p.final) finish(g, "out", ctx.now, p.player);
  else if (g.settings.challenge === "double") endTurn(g, ctx.now, true);
}

/** Keeps the position after each new log entry, for replays. */
function record(g: GameState) {
  if (g.history && g.history.length <= g.log.length) g.history.push(snapshot(g));
}

/** When the clock will next change the game by itself, if ever. */
export const nextClockEvent = (g: GameState): number | null => nextRunOut(g)?.at ?? null;

function nextRunOut(g: GameState): { type: "forfeit" | "timeout"; at: number } | null {
  if (g.result) return null;
  const at = forfeitAt(g);
  // The total clock can't run out after the move clock has, since it's paused.
  if (g.moveDeadline === null || at <= g.moveDeadline) return { type: "forfeit", at };
  return { type: "timeout", at: g.moveDeadline + RESCUE_SECONDS * 1000 };
}

/** Applies every clock event up to `now`, each at the moment it was due. */
export function advanceClock(state: GameState, now: number): GameState {
  const g = structuredClone(state);
  for (let next = nextRunOut(g); next && next.at <= now; next = nextRunOut(g)) {
    runOut(g, next.type, next.at);
    record(g);
  }
  return g;
}

/** The current player is out of time, either for the game or for this move. */
function runOut(g: GameState, type: "forfeit" | "timeout", at: number) {
  const player = g.turn;
  g.log.push({ type, player });
  if (type === "forfeit") leave(g, player, "time", at);
  else if (g.pending?.final) finish(g, "out", at, g.pending.player);
  else {
    g.pending = null;
    endTurn(g, at, true);
  }
}

function forfeitAt(g: GameState): number {
  const s = g.settings;
  if (s.clock === "move") return Infinity;
  const minutes = s.totalMinutes + (s.overtime === "points" ? s.overtimeCapMinutes : 0);
  return g.turnStartedAt + minutes * 60_000 - g.players[g.turn].usedMs;
}

function leave(g: GameState, who: number, how: "resigned" | "time", now: number) {
  g.players[who].left = { how, at: now };
  const wasTurn = g.turn === who;
  if (wasTurn && g.pending?.final) return finish(g, "out", now, g.pending.player);
  if (active(g).length < 2) return finish(g, "left", now);
  if (wasTurn) {
    g.pending = null;
    stopClock(g, now);
    startTurn(g, nextPlayer(g), now);
  }
}

function endTurn(g: GameState, now: number, scoreless: boolean) {
  g.scoreless = scoreless ? g.scoreless + 1 : 0;
  if (tooManyScoreless(g)) return finish(g, "scoreless", now);
  stopClock(g, now);
  startTurn(g, nextPlayer(g), now);
}

function startTurn(g: GameState, who: number, now: number) {
  g.turn = who;
  g.turnStartedAt = now;
  g.moveDeadline = g.settings.clock === "total" ? null : now + g.settings.moveSeconds * 1000;
}

function stopClock(g: GameState, now: number) {
  g.players[g.turn].usedMs += Math.min(now, g.moveDeadline ?? Infinity) - g.turnStartedAt;
  g.turnStartedAt = now;
}

function nextPlayer(g: GameState): number {
  let i = g.turn;
  do i = (i + 1) % g.players.length;
  while (g.players[i].left);
  return i;
}

function finish(g: GameState, reason: Result["reason"], now: number, wentOut?: number) {
  stopClock(g, now);
  g.pending = null;
  g.moveDeadline = null;
  const adjustments = g.players.map(() => ({ rack: 0, overtime: 0 }));
  const playing = active(g);

  if (reason === "scoreless") for (const i of playing) adjustments[i].rack = -rackValue(g.players[i].rack);
  if (reason === "out" && wentOut !== undefined && !g.players[wentOut].left) {
    const others = playing.filter((i) => i !== wentOut);
    const total = others.reduce((sum, i) => sum + rackValue(g.players[i].rack), 0);
    if (g.players.length === 2) adjustments[wentOut].rack = 2 * total;
    else {
      for (const i of others) adjustments[i].rack = -rackValue(g.players[i].rack);
      adjustments[wentOut].rack = total;
    }
  }

  const s = g.settings;
  g.players.forEach((p, i) => {
    const over = p.usedMs - s.totalMinutes * 60_000;
    if (s.clock !== "move" && s.overtime === "points" && over > 0)
      adjustments[i].overtime = -Math.ceil(over / 60_000) * s.overtimePoints;
    p.score += adjustments[i].rack + adjustments[i].overtime;
  });

  // Anyone who left ranks below everyone who stayed; among them, whoever stayed longest is higher.
  const gone = g.players.map((_, i) => i).filter((i) => g.players[i].left);
  const ranking = [
    ...[...playing].sort((a, b) => g.players[b].score - g.players[a].score),
    ...gone.sort((a, b) => g.players[b].left!.at - g.players[a].left!.at),
  ];
  const best = g.players[ranking[0]].score;
  g.result = { reason, ranking, winners: playing.filter((i) => g.players[i].score === best), adjustments };
}

const active = (g: GameState) => g.players.map((_, i) => i).filter((i) => !g.players[i].left);
const tooManyScoreless = (g: GameState) => g.scoreless >= 3 * active(g).length;

/** Removes the given tiles from a rack, or throws if they aren't all there. */
function without(rack: string[], tiles: string[]): string[] {
  const rest = [...rack];
  for (const t of tiles) {
    const i = rest.indexOf(t);
    if (i < 0) throw new RuleError("You don't have those tiles.");
    rest.splice(i, 1);
  }
  return rest;
}

function shuffle<T>(items: T[], random: (n: number) => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
