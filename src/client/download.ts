import { writeGame } from "../shared/gamefile";
import type { Moment } from "../shared/replay";
import type { GameView, RoomView } from "../shared/view";

/** Saves a finished game to the player's device. See NOTATION.md. */
export function downloadGame(room: RoomView, game: GameView, history: Moment[]) {
  // Swedish dates are written YYYY-MM-DD.
  const date = new Date(room.createdAt).toLocaleDateString("sv-SE");
  const players = game.players.map((p) => p.name);
  const text = writeGame({ settings: room.settings, date, players, history, log: game.log });
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${["wordyard", date, ...players].join(" ").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/-$/, "")}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
