import { useEffect, useMemo, useRef, useState } from "react";
import { BONUSES, CENTER, SIZE } from "../shared/board";
import { readBoard, type BestPlay, type Moment } from "../shared/replay";
import { WORD_LISTS, type Settings } from "../shared/settings";
import type { GameView } from "../shared/view";
import { placeBadge } from "./badge";
import { BONUS_LABEL, DefinitionCredit, Definitions, describe, formatTime, listNames, Outcome, TileFace } from "./parts";

export interface ReplayProps {
  settings: Settings; game: GameView; history: Moment[]; loadBest: () => Promise<(BestPlay | null)[]>; onClose: () => void;
  /** For a game whose players can look at the same position together. `on` is whether this player is. */
  shared?: {
    on: boolean; onToggle: (on: boolean) => void; step: number; onStep: (to: number) => void;
    others: string[]; connected: boolean; error: string | null;
  };
}

/** Steps through a finished game. Step n is the position after n moves, with the next player about to move. */
export function Replay({ settings: s, game, history, loadBest, onClose, shared }: ReplayProps) {
  const [ownStep, setOwnStep] = useState(history.length - 1);
  const [showBest, setShowBest] = useState(false);
  const [best, setBest] = useState<(BestPlay | null)[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const last = history.length - 1;
  const step = shared?.step ?? ownStep;
  const stuck = !!shared?.on && !shared.connected;
  const problem = stuck ? "Reconnecting…" : shared?.on ? shared.error : null;
  const go = (to: number) => {
    const target = Math.max(0, Math.min(last, to));
    if (target !== step && !stuck) (shared?.onStep ?? setOwnStep)(target);
  };

  useEffect(() => {
    loadBest().then(setBest, (e) => setError(e.message));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The slider handles its own arrow keys.
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as Element).closest("input[type=range]")) return;
      const to = { ArrowLeft: step - 1, ArrowRight: step + 1, Home: 0, End: last }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      go(to);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [step, last, stuck]);

  // Keep the current move in view, by scrolling only the list and never the page.
  const log = useRef<HTMLElement>(null);
  useEffect(() => {
    const list = log.current!;
    const item = list.querySelector("[aria-current]")!.getBoundingClientRect();
    const view = list.getBoundingClientRect();
    if (item.top < view.top) list.scrollTop += item.top - view.top - 8;
    else if (item.bottom > view.bottom) list.scrollTop += item.bottom - view.bottom + 8;
  }, [step]);

  const now = history[step];
  const board = useMemo(() => readBoard(now.board), [now]);
  const name = (i: number) => (i === game.me ? "You" : game.players[i].name);
  const top = (showBest && best?.[step]) || null;
  const badge = top && placeBadge(board, top.placements.map((p) => p.cell));
  const next = game.log[step];
  const leftAlready = (i: number) => game.log.slice(0, step).some((e) => (e.type === "resigned" || e.type === "forfeit") && e.player === i);

  return (
    <div className="game replay">
      <header className="topbar">
        <button className="quiet" onClick={onClose}>Close replay</button>
        <span className="grow" />
        <span>{WORD_LISTS[s.wordList]}</span>
        <span>Bag ({now.bagCount})</span>
      </header>

      <ul className="players">
        {game.players.map((p, i) => {
          const left = s.totalMinutes * 60_000 - now.usedMs[i];
          return (
            <li key={p.id} className={`${now.turn === i ? "current" : ""} ${leftAlready(i) ? "gone" : ""}`} aria-current={now.turn === i || undefined}>
              <div>
                <span className="name">{p.name}{i === game.me && " (you)"}</span>
                {s.clock !== "move" && <span className={`detail ${left < 0 ? "offline" : ""}`}>{formatTime(left)}</span>}
              </div>
              <div><span className="score">{now.scores[i]} <small>{Math.abs(now.scores[i]) === 1 ? "pt" : "pts"}</small></span></div>
              <Tiles className="known" rack={now.racks[i]} />
            </li>
          );
        })}
      </ul>

      <div className="table">
        <div className="board" role="group" aria-label="Board">
          {BONUSES.map((bonus, cell) => {
            const played = board[cell];
            const suggested = top?.placements.find((p) => p.cell === cell);
            const tile = played ?? suggested;
            const label = `Row ${Math.floor(cell / SIZE) + 1}, column ${(cell % SIZE) + 1}`;
            return (
              <div key={cell} className={`cell fixed ${bonus ?? ""}`} aria-label={tile ? `${label}: ${tile.letter}${played ? "" : ", best play"}` : label}>
                {tile ? <TileFace letter={tile.letter} blank={tile.blank} className={!played ? "best" : now.lastPlay.includes(cell) ? "latest" : ""} />
                  : bonus && <span className="bonus">{cell === CENTER ? "★" : BONUS_LABEL[bonus]}</span>}
                {badge?.cell === cell && <span aria-hidden className={`badge best ${badge.spot}`}>{top!.score}</span>}
              </div>
            );
          })}
        </div>

        <div className="replay-controls">
          <button aria-label="First position" disabled={stuck || step === 0} onClick={() => go(0)}>⏮︎</button>
          <button aria-label="Previous move" disabled={stuck || step === 0} onClick={() => go(step - 1)}>◀︎</button>
          <input type="range" aria-label="Move" disabled={stuck} min={0} max={last} value={step} onChange={(e) => go(e.target.valueAsNumber)} />
          <button aria-label="Next move" disabled={stuck || step === last} onClick={() => go(step + 1)}>▶︎</button>
          <button aria-label="Last position" disabled={stuck || step === last} onClick={() => go(last)}>⏭︎</button>
        </div>
        {shared && (
          <div className="shared">
            <label className="check"><input type="checkbox" checked={shared.on} onChange={(e) => shared.onToggle(e.target.checked)} />Shared view</label>
            <span className={problem ? "error" : "hint"} role="status">
              {problem
                ?? (!shared.others.length ? shared.on && "Nobody else is here yet."
                  : shared.on ? `With ${listNames(shared.others)}. Anyone here can move it.`
                  : `${listNames(shared.others)} ${shared.others.length > 1 ? "are" : "is"} here.`)}
            </span>
          </div>
        )}

        <div className="status" aria-live="polite">
          {now.turn !== null && <>
            <div className="whose-turn">
              <strong>{now.turn === game.me ? "Your turn." : `${name(now.turn)}'s turn.`}</strong>
              <label className="check"><input type="checkbox" checked={showBest} onChange={(e) => setShowBest(e.target.checked)} />Show best play</label>
            </div>
            {!showBest ? null
              : error ? <p className="error">{error}</p>
              : !best ? <p>Finding the best play…</p>
              : top ? <>
                <p className="best-text">Highest-scoring play: {top.words.join(", ")} for {top.score}</p>
                <Definitions words={[{ ...top.definition, valid: true }]} wordList={WORD_LISTS[s.wordList]} />
              </>
              : <p>No valid play was possible.</p>}
          </>}
          {/* What they really played can give the best play away. */}
          {!next ? <Outcome game={game} name={name} /> : (showBest || now.turn === null) && <p>Next: {describe(next, name)}.</p>}
        </div>

        {now.turn !== null && <Tiles className="rack" rack={now.racks[now.turn]} />}
      </div>

      <section className="log" ref={log}>
        <h2>Moves</h2>
        <ol>
          <li><button aria-current={step === 0 ? "step" : undefined} onClick={() => go(0)}>Start</button></li>
          {game.log.map((entry, i) => (
            <li key={i}>
              <button aria-current={step === i + 1 ? "step" : undefined} onClick={() => go(i + 1)}>{describe(entry, name)}</button>
              {entry.type === "challenge" && entry.definitions && <Definitions words={entry.definitions} wordList={WORD_LISTS[s.wordList]} />}
            </li>
          ))}
        </ol>
        <DefinitionCredit />
      </section>
    </div>
  );
}

function Tiles({ rack, className }: { rack: string; className: string }) {
  const tiles = [...rack];
  return (
    <div className={className} role="img" aria-label={tiles.length ? `Tiles: ${tiles.map((t) => (t === "?" ? "blank" : t)).join(", ")}` : "No tiles"}>
      {tiles.map((t, i) => <TileFace key={i} letter={t === "?" ? "" : t} blank={t === "?"} />)}
    </div>
  );
}
