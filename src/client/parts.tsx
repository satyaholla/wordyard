// Pieces shared by the live game and the replay.
import type { PointerEvent as ReactPointerEvent } from "react";
import { LETTER_VALUES } from "../shared/board";
import type { Definition, LogEntry } from "../shared/engine";
import type { GameView } from "../shared/view";

export const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
export const BONUS_LABEL = { TW: "3W", DW: "2W", TL: "3L", DL: "2L" };

export function TileFace({ letter, blank, id, className = "", onPointerDown }: {
  letter: string; blank: boolean; id?: number; className?: string; onPointerDown?: (e: ReactPointerEvent) => void;
}) {
  return (
    <span data-tile={id} className={`tile ${blank ? "blank" : ""} ${className}`} onPointerDown={onPointerDown}>
      {letter}{!blank && <sub>{LETTER_VALUES[letter]}</sub>}
    </span>
  );
}

export function Definitions({ words, wordList }: { words: Definition[]; wordList: string }) {
  return (
    <dl className="definitions">
      {words.map(({ word, valid, text }) => (
        <div key={word} className={valid ? "" : "invalid"}>
          <dt>{word}</dt>
          <dd>{!valid ? `Not in the ${wordList} word list.` : text ?? "Valid, but no definition was found."}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Wiktionary's license requires this wherever its definitions can appear. */
export function DefinitionCredit() {
  return (
    <p className="hint">
      Definitions come from the word list if it has them. Otherwise they come from <a href="https://en.wiktionary.org" target="_blank" rel="noreferrer">Wiktionary</a>,
      shortened, under <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>, or from Collins.
    </p>
  );
}

export function TwoLetterWords({ words, byLast, onChange }: { words: string[]; byLast: boolean; onChange: (byLast: boolean) => void }) {
  const key = byLast ? 1 : 0;
  const option = (label: string, value: boolean) => (
    <label><input type="radio" name="group-by" checked={byLast === value} onChange={() => onChange(value)} />{label}</label>
  );
  return (
    <>
      <fieldset className="segmented"><legend>Group by</legend>{option("First letter", false)}{option("Last letter", true)}</fieldset>
      <dl className="word-groups">
        {LETTERS.map((letter) => ({ letter, group: words.filter((w) => w[key] === letter) })).filter((g) => g.group.length).map(({ letter, group }) => (
          <div key={letter}>
            <dt>{letter}</dt>
            <dd>{group.map((w) => <span key={w}>{byLast ? <>{w[0]}<b>{w[1]}</b></> : <><b>{w[0]}</b>{w[1]}</>}</span>)}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function formatTime(ms: number): string {
  // Round so a countdown reads 0:01 until it really ends, and overtime counts up from 0:00.
  const seconds = ms >= 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000);
  return `${ms < 0 ? "-" : ""}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function Outcome({ game, name }: { game: GameView; name: (i: number) => string }) {
  const { winners, ranking, adjustments, reason } = game.result!;
  const title = winners.length > 1 ? `Tie between ${winners.map(name).join(" and ")}` : winners[0] === game.me ? "You win!" : `${name(winners[0])} wins`;
  return (
    <div className="outcome">
      <h2>{title}</h2>
      <p>{{ out: "The last tile was played.", scoreless: "Too many scoreless turns in a row.", left: "Everyone else left." }[reason]}</p>
      <ol>
        {ranking.map((i) => (
          <li key={i}>
            <strong>{name(i)}: {game.players[i].score}</strong>
            {adjustments[i].rack !== 0 && ` (${signed(adjustments[i].rack)} for tiles)`}
            {adjustments[i].overtime !== 0 && ` (${signed(adjustments[i].overtime)} for overtime)`}
            {!!game.players[i].rack?.length && `, left with ${game.players[i].rack!.map((t) => (t === "?" ? "blank" : t)).join(" ")}`}
          </li>
        ))}
      </ol>
    </div>
  );
}

/** "Ann", "Ann and Bob", or "Ann, Bob, and Cy". */
export const listNames = (names: string[]) => new Intl.ListFormat("en").format(names);

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

export function describe(e: LogEntry, name: (i: number) => string): string {
  const who = name(e.player);
  switch (e.type) {
    case "play": return `${who} played ${e.words.join(", ")} for ${e.score}`;
    case "exchange": return `${who} exchanged ${e.count} ${e.count === 1 ? "tile" : "tiles"}`;
    case "pass": return `${who} passed`;
    case "timeout": return `${who} ran out of time for the move`;
    case "resigned": return `${who} resigned`;
    case "forfeit": return `${who} ran out of time and lost`;
    case "accept": return `${who} accepted the final play`;
    case "final-invalid": return `${who} tried to go out with ${e.words.join(", ")}, which was invalid`;
    case "challenge": {
      const target = e.target < 0 ? "" : name(e.target);
      const whose = target === "You" ? "your" : `${target}'s`;
      if (e.success) return `${who} challenged ${whose} play: invalid, so it was undone`;
      return `${who} challenged ${whose} play: valid${e.penalty ? `, minus ${e.penalty} points` : ""}`;
    }
  }
}
