// What each player is allowed to see. Racks and the bag never leave the server except through here.
import type { GameState, LogEntry, Result } from "./engine";
import type { Board } from "./placement";
import type { BestPlay, Moment } from "./replay";
import type { Settings } from "./settings";

export interface GameView {
  me: number;
  players: { id: string; name: string; score: number; usedMs: number; tiles: number; left: null | "resigned" | "time"; rack: string[] | null }[];
  rack: string[];
  board: Board;
  bagCount: number;
  turn: number;
  turnStartedAt: number;
  moveDeadline: number | null;
  pending: { player: number; words: string[]; score: number; final: boolean } | null;
  lastPlay: number[];
  log: LogEntry[];
  result: Result | null;
  /** Everyone's tiles throughout the game, so it's only sent once the game is over. */
  history: Moment[] | null;
}

/** A replay that players step through together. */
export interface SharedReplay {
  step: number;
  /** User ids of the players in it. */
  viewers: string[];
}

export interface RoomView {
  id: string;
  status: "waiting" | "playing" | "over";
  hostId: string;
  rulesetName: string;
  settings: Settings;
  maxPlayers: number;
  hasPassword: boolean;
  members: { id: string; name: string; online: boolean }[];
  /** Null during a game that doesn't show them. */
  twoLetterWords: string[] | null;
  game: GameView | null;
  /** Null if nobody is in it. */
  replay: SharedReplay | null;
  createdAt: number;
  serverNow: number;
}

/** A game that was uploaded to look back on. */
export interface Review {
  settings: Settings;
  /** When it was played, as YYYY-MM-DD. */
  date: string;
  game: GameView;
  /** Null if the game's word list isn't installed. */
  best: (BestPlay | null)[] | null;
  /** Also null in that case. */
  twoLetterWords: string[] | null;
}

export type ServerMessage =
  | { type: "room"; room: RoomView }
  /** `ack` is the number of the message this answers, and only goes to whoever sent it. */
  | { type: "replay"; replay: SharedReplay | null; ack?: number }
  | { type: "error"; message: string }
  | { type: "closed" };

export function viewFor(g: GameState, userId: string): GameView {
  const me = g.players.findIndex((p) => p.id === userId);
  return {
    me,
    players: g.players.map((p) => ({
      id: p.id, name: p.name, score: p.score, usedMs: p.usedMs, tiles: p.rack.length, left: p.left?.how ?? null,
      rack: g.result ? p.rack : null,
    })),
    rack: g.players[me]?.rack ?? [],
    board: g.board,
    bagCount: g.bag.length,
    turn: g.turn,
    turnStartedAt: g.turnStartedAt,
    moveDeadline: g.moveDeadline,
    pending: g.pending && { player: g.pending.player, words: g.pending.words, score: g.pending.score, final: g.pending.final },
    lastPlay: g.lastPlay,
    log: g.log,
    result: g.result,
    history: (g.result && g.history) ?? null,
  };
}
