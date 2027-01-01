// Positions from a finished game, one after each entry in its log, for replaying it.
import type { GameState } from "./engine";
import type { Board, Placement } from "./placement";

export interface Moment {
  /** Whose turn it is, or null if they can't make a play: the game is over, or they must accept or challenge a final play. */
  turn: number | null;
  /** One character per square: "." is empty, and lowercase is a blank. */
  board: string;
  /** One character per tile, for each player. "?" is a blank. */
  racks: string[];
  scores: number[];
  usedMs: number[];
  bagCount: number;
  lastPlay: number[];
}

/** The highest-scoring valid play from a position. */
export interface BestPlay {
  placements: Placement[];
  words: string[];
  score: number;
  /** What its main word means, or null if that isn't known. */
  definition: { word: string; text: string | null };
}

/** The word a play was made for, rather than the ones it also formed. A single tile can make two, so then it's the longer. */
export const mainWord = ({ placements, words }: Pick<BestPlay, "placements" | "words">) =>
  placements.length > 1 ? words[0] : words.reduce((a, b) => (b.length > a.length ? b : a));

export const snapshot = (g: GameState): Moment => ({
  turn: g.result || g.pending?.final ? null : g.turn,
  board: g.board.map((c) => (!c ? "." : c.blank ? c.letter.toLowerCase() : c.letter)).join(""),
  racks: g.players.map((p) => p.rack.join("")),
  scores: g.players.map((p) => p.score),
  usedMs: g.players.map((p) => p.usedMs),
  bagCount: g.bag.length,
  lastPlay: g.lastPlay,
});

export const readBoard = (board: string): Board =>
  [...board].map((c) => (c === "." ? null : { letter: c.toUpperCase(), blank: c !== c.toUpperCase() }));
