import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { BONUSES, CENTER, RACK_SIZE, SIZE, unseenTiles } from "../shared/board";
import type { Action } from "../shared/engine";
import { evaluate } from "../shared/placement";
import { exchangeLimit, RESCUE_SECONDS, WORD_LISTS } from "../shared/settings";
import type { GameView, RoomView } from "../shared/view";
import { placeBadge } from "./badge";
import { downloadGame } from "./download";
import { BONUS_LABEL, DefinitionCredit, Definitions, describe, formatTime, LETTERS, listNames, Outcome, TileFace, TwoLetterWords } from "./parts";
import { moveToSlot, shifts, slotAt, slotPitch, TILE_HEIGHT, tileWidth } from "./rack";
import { Dialog, SettingsList } from "./ui";
import type { useRoom } from "./useRoom";
import { useTileMotion } from "./useTileMotion";

interface RackTile { id: number; letter: string }
interface Draft { tile: number; cell: number; letter: string; blank: boolean }
/** What a dragged tile is over: a gap in the rack, or a square on the board. */
type Over = { slot: number; cell?: undefined } | { cell: number; slot?: undefined } | null;
/** A tile being dragged. Its position isn't here, so moving it doesn't redraw the game. */
interface Drag { tile: number; over: Over; width: number; pitch: number; style: CSSProperties }
/** A pointer held down on a tile. It becomes a drag once it moves. */
interface Press {
  tile: number; pointerId: number; startX: number; startY: number; x: number; y: number;
  /** Where on the tile it was grabbed, how far the tile rises, and its size then compared with a rack tile. */
  grabX: number; grabY: number; lift: number; scale: number; width: number; pitch: number; moved: boolean;
}

let nextTileId = 1;

/** Keeps the player's own tile order when the server sends a new rack. */
function reconcile(current: RackTile[], rack: string[]): RackTile[] {
  const incoming = [...rack];
  const kept = current.filter((t) => {
    const i = incoming.indexOf(t.letter);
    if (i >= 0) incoming.splice(i, 1);
    return i >= 0;
  });
  return [...kept, ...incoming.map((letter) => ({ id: nextTileId++, letter }))];
}

export function Game({ live, room, game, go, onReplay }: {
  live: ReturnType<typeof useRoom>; room: RoomView; game: GameView; go: (to: string) => void; onReplay: () => void;
}) {
  const { send, connected, error, clockOffset } = live;
  const [tiles, setTiles] = useState<RackTile[]>(() => reconcile([], game.rack));
  const [draft, setDraft] = useState<Draft[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [cursor, setCursor] = useState<{ cell: number; down: boolean } | null>(null);
  const [exchange, setExchange] = useState<number[] | null>(null);
  const [blankAt, setBlankAt] = useState<{ tile: number; cell: number } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [wordsByLast, setWordsByLast] = useState(false);
  const [panel, setPanel] = useState<"rules" | "words" | "bag" | null>(null);

  const myTurn = !game.result && game.turn === game.me;
  const mustDecide = myTurn && !!game.pending?.final;
  const timeUp = useTimeUp(game.moveDeadline, clockOffset);
  const canMove = myTurn && !timeUp;
  const canExchange = exchangeLimit(room.settings, game.bagCount);
  const opponents = game.players.filter((_, i) => i !== game.me);
  const name = (i: number) => (i === game.me ? "You" : game.players[i].name);

  const rackKey = [...game.rack].sort().join("");
  useEffect(() => {
    // Played tiles are gone, even if the same letter was drawn again.
    const played = new Set(draft.filter((d) => game.board[d.cell]).map((d) => d.tile));
    setTiles((t) => reconcile(t.filter((x) => !played.has(x.id)), game.rack));
  }, [rackKey]);
  // Drop drafted tiles that were played, taken back, or covered by someone else's play.
  useEffect(() => setDraft((d) => {
    const next = d.filter((p) => tiles.some((t) => t.id === p.tile) && !game.board[p.cell]);
    return next.length === d.length ? d : next;
  }), [tiles, game.board]);
  // Losing the turn, for example to the clock, returns unsubmitted tiles.
  const hadTurn = useRef(myTurn);
  useEffect(() => {
    if (hadTurn.current && !myTurn) { setDraft([]); setExchange(null); setBlankAt(null); }
    hadTurn.current = myTurn;
  }, [myTurn]);

  const tileById = (id: number) => tiles.find((t) => t.id === id);
  const inRack = tiles.filter((t) => !draft.some((d) => d.tile === t.id));

  const recall = useCallback((tile: number) => setDraft((d) => d.filter((p) => p.tile !== tile)), []);
  const place = (tile: number, cell: number, letter?: string) => {
    const t = tileById(tile);
    if (!t || game.result || game.board[cell] || draft.some((d) => d.cell === cell && d.tile !== tile)) return;
    const blank = t.letter === "?";
    const chosen = blank ? letter ?? draft.find((d) => d.tile === tile)?.letter : t.letter;
    setSelected(null);
    if (!chosen) return setBlankAt({ tile, cell });
    setDraft((d) => [...d.filter((p) => p.tile !== tile), { tile, cell, letter: chosen, blank }]);
  };

  const preview = useMemo(() => {
    if (!draft.length) return null;
    try {
      return { score: evaluate(game.board, draft).score, problem: null };
    } catch (e) {
      return { score: 0, problem: (e as Error).message };
    }
  }, [draft, game.board]);

  const action = (a: Action) => send({ type: "action", action: a });
  const submit = () => {
    if (canMove && !mustDecide && preview && !preview.problem)
      action({ type: "play", placements: draft.map(({ cell, letter, blank }) => ({ cell, letter, blank })) });
  };

  const clickTile = (id: number) => {
    if (exchange?.includes(id)) return setExchange(exchange.filter((t) => t !== id));
    if (exchange) return exchange.length < canExchange ? setExchange([...exchange, id]) : undefined;
    if (draft.some((d) => d.tile === id)) return recall(id);
    setSelected(selected === id ? null : id);
  };
  const clickCell = (cell: number) => {
    if (game.board[cell]) return;
    if (selected !== null) return place(selected, cell);
    setCursor((c) => (c?.cell === cell ? { cell, down: !c.down } : { cell, down: c?.down ?? false }));
  };

  const table = useRef<HTMLDivElement>(null);
  const rack = useRef<HTMLDivElement>(null);
  const float = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const released = useRef<Parameters<typeof useTileMotion>[1]["current"]>(null);
  useTileMotion(table, released);

  const isFree = (cell: number, tile: number) => !game.board[cell] && !draft.some((d) => d.cell === cell && d.tile !== tile);
  /** The tile lands where it looks like it will, so this goes by the tile's center and not the pointer. */
  const locate = (p: Press): Over => {
    const x = p.x - p.grabX + p.width / 2;
    const y = p.y - p.grabY - p.lift + TILE_HEIGHT / 2;
    const r = rack.current?.getBoundingClientRect();
    const near = (v: number, from: number, to: number, margin: number) => v > from - margin && v < to + margin;
    // A tile raised above a finger is still over the rack while the finger is.
    if (r && near(x, r.left, r.right, 30) && (near(y, r.top, r.bottom, 12) || near(p.y, r.top, r.bottom, 12)))
      return { slot: slotAt(x - (r.left + r.right) / 2, inRack.filter((t) => t.id !== p.tile).length + 1, p.pitch) };
    const cell = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-cell]");
    return cell && !exchange ? { cell: Number(cell.dataset.cell) } : null;
  };
  const drop = (p: Press) => {
    const over = locate(p);
    if (over?.cell !== undefined) return place(p.tile, over.cell);
    if (!over) return;
    recall(p.tile);
    setTiles((all) => moveToSlot(all, p.tile, over.slot, (t) => !draft.some((d) => d.tile === t.id)));
  };
  const moveFloat = () => {
    const p = press.current;
    if (p && float.current) float.current.style.transform = `translate(${p.x - p.grabX}px, ${p.y - p.grabY}px)`;
  };
  useLayoutEffect(moveFloat);
  const latest = useRef({ drop, clickTile, locate });
  latest.current = { drop, clickTile, locate };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (p?.pointerId !== e.pointerId) return;
      p.x = e.clientX;
      p.y = e.clientY;
      p.moved ||= Math.hypot(p.x - p.startX, p.y - p.startY) > 6;
      if (!p.moved) return;
      moveFloat();
      const over = latest.current.locate(p);
      setDrag((d) => (d && d.over?.slot === over?.slot && d.over?.cell === over?.cell ? d : {
        tile: p.tile, over, width: p.width, pitch: p.pitch,
        style: { transformOrigin: `${p.grabX}px ${p.grabY}px`, "--lift": `${-p.lift}px`, "--from": p.scale } as CSSProperties,
      }));
    };
    const end = (e: PointerEvent) => {
      const p = press.current;
      if (p?.pointerId !== e.pointerId) return;
      press.current = null;
      const r = float.current?.firstElementChild?.getBoundingClientRect();
      if (r) released.current = { tile: p.tile, at: { x: r.left, y: r.top, w: r.width, h: r.height } };
      setDrag(null);
      if (e.type === "pointercancel") return;
      if (p.moved) latest.current.drop({ ...p, x: e.clientX, y: e.clientY });
      else latest.current.clickTile(p.tile);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
    };
  }, []);
  const startDrag = (tile: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0 || !e.isPrimary || !rack.current) return;
    e.preventDefault();
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    const r = e.currentTarget.getBoundingClientRect();
    const style = getComputedStyle(rack.current);
    const inner = rack.current.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    const width = tileWidth(inner);
    press.current = {
      tile, pointerId: e.pointerId, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY,
      grabX: ((e.clientX - r.left) / r.width) * width, grabY: ((e.clientY - r.top) / r.height) * TILE_HEIGHT,
      lift: e.pointerType === "touch" ? 40 : 0, scale: r.width / width, width, pitch: slotPitch(inner), moved: false,
    };
  };
  // The tile being dragged can disappear, for example if the game ends.
  const dragGone = !!drag && (!tileById(drag.tile) || !!game.result);
  useEffect(() => {
    if (dragGone) { press.current = null; setDrag(null); }
  }, [dragGone]);

  // Typing: click a square, then type. Clicking it again switches direction.
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || drag || panel || blankAt || exchange || game.result) return;
    if ((e.target as Element).closest("input, select, textarea, dialog")) return;
    const free = (c: number) => !game.board[c] && !draft.some((d) => d.cell === c);
    const move = (from: number, step: number) => {
      const next = from + step;
      const sameLine = Math.abs(step) === SIZE || Math.floor(next / SIZE) === Math.floor(from / SIZE);
      return next >= 0 && next < SIZE * SIZE && sameLine ? next : null;
    };
    const arrow = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -SIZE, ArrowDown: SIZE }[e.key];
    if (arrow) {
      e.preventDefault();
      const next = move(cursor?.cell ?? CENTER, cursor ? arrow : 0);
      if (next !== null) setCursor({ cell: next, down: Math.abs(arrow) === SIZE });
    } else if (e.key === "Enter" && !(e.target as Element).closest("button")) submit();
    else if (e.key === "Escape") { setDraft([]); setSelected(null); setCursor(null); }
    else if (e.key === "Backspace" && draft.length) {
      e.preventDefault();
      const last = draft[draft.length - 1];
      recall(last.tile);
      setCursor({ cell: last.cell, down: cursor?.down ?? false });
    } else if (cursor && /^[a-z]$/i.test(e.key)) {
      const letter = e.key.toUpperCase();
      const step = cursor.down ? SIZE : 1;
      let cell: number | null = cursor.cell;
      while (cell !== null && !free(cell)) cell = move(cell, step);
      const tile = inRack.find((t) => t.letter === letter) ?? inRack.find((t) => t.letter === "?");
      if (cell === null || !tile) return;
      place(tile.id, cell, letter);
      let next = move(cell, step);
      while (next !== null && !free(next)) next = move(next, step);
      setCursor({ cell: next ?? cell, down: cursor.down });
    }
  };
  const keyHandler = useRef(onKey);
  keyHandler.current = onKey;
  useEffect(() => {
    const handler = (e: KeyboardEvent) => keyHandler.current(e);
    addEventListener("keydown", handler);
    return () => removeEventListener("keydown", handler);
  }, []);

  const dragged = drag ? tileById(drag.tile) : null;
  const aside = drag && shifts(inRack.map((t) => t.id), drag.tile, drag.over?.slot ?? null);
  const target = drag?.over?.cell !== undefined && isFree(drag.over.cell, drag.tile) ? drag.over.cell : null;
  // No score while a placed tile is being held, since the play is changing.
  const score = preview && !preview.problem && !draft.some((d) => d.tile === dragged?.id) ? preview.score : null;
  const badge = score === null ? null : placeBadge(game.board, draft.map((d) => d.cell));
  const problem = !connected ? "Reconnecting…" : error?.message ?? null;
  const pending = game.pending;
  const wordList = WORD_LISTS[room.settings.wordList];
  const latestMove = game.log.at(-1);
  const sharing = game.players.flatMap((p, i) => (room.replay?.viewers.includes(p.id) ? [name(i)] : []));

  return (
    <div className="game">
      <header className="topbar">
        <button className="quiet" onClick={() => go("/")}>Lobby</button>
        <span className="grow" />
        <button className="quiet" onClick={() => setPanel("bag")}>Bag ({game.bagCount})</button>
        {room.twoLetterWords && <button className="quiet" onClick={() => setPanel("words")}>2-letter words</button>}
        <button className="quiet" onClick={() => setPanel("rules")}>Rules</button>
        {!game.result && !game.players[game.me].left && (
          <button className="quiet" onClick={() => confirm("Resign this game?") && action({ type: "resign" })}>Resign</button>
        )}
      </header>

      <Scoreboard room={room} game={game} clockOffset={clockOffset} />

      <div className="table" ref={table}>
        <div className="board" role="group" aria-label="Board">
          {BONUSES.map((bonus, cell) => {
            const played = game.board[cell];
            const mine = draft.find((d) => d.cell === cell);
            const label = `Row ${Math.floor(cell / SIZE) + 1}, column ${(cell % SIZE) + 1}`;
            return (
              <div key={cell} data-cell={cell} className={`cell ${bonus ?? ""} ${target === cell ? "target" : ""}`} onClick={() => !mine && clickCell(cell)}
                aria-label={played || mine ? `${label}: ${(played ?? mine)!.letter}` : label}>
                {played ? <TileFace letter={played.letter} blank={played.blank} className={game.lastPlay.includes(cell) ? "latest" : ""} />
                  : mine ? <TileFace key={mine.tile} id={mine.tile} letter={mine.letter} blank={mine.blank} className={`draft ${dragged?.id === mine.tile ? "lifted-out" : ""}`} onPointerDown={startDrag(mine.tile)} />
                  : cursor?.cell === cell ? <span className="cursor">{cursor.down ? "↓" : "→"}</span>
                  : bonus && <span className="bonus">{cell === CENTER ? "★" : BONUS_LABEL[bonus]}</span>}
                {badge?.cell === cell && <span aria-hidden className={`badge ${badge.spot}`}>{score}</span>}
              </div>
            );
          })}
        </div>

        <div className="status" aria-live="polite">
          {game.result && <Outcome game={game} name={name} />}
          {game.history && (
            <div className="buttons">
              <button className="primary" onClick={onReplay}>Replay game</button>
              <button onClick={() => downloadGame(room, game, game.history!)}>Download game</button>
            </div>
          )}
          {sharing.length > 0 && <p className="hint">{listNames(sharing)} {sharing.length > 1 || sharing[0] === "You" ? "are" : "is"} in the replay's shared view.</p>}
          {latestMove?.type === "challenge" && latestMove.definitions && (
            <div className="ruling">
              <p>{describe(latestMove, name)}.</p>
              <Definitions words={latestMove.definitions} wordList={wordList} />
            </div>
          )}
          {timeUp && (
            <div className="time-up">
              <Countdown to={game.moveDeadline! + RESCUE_SECONDS * 1000} clockOffset={clockOffset} />
              <p>
                <strong>{myTurn ? "You're" : `${name(game.turn)} is`} out of time.</strong>{" "}
                {!myTurn ? "Without more time, the turn is lost." : `Your turn is lost unless ${opponents.length === 1 ? opponents[0].name : "an opponent"} gives you more.`}
              </p>
            </div>
          )}
          {pending && myTurn && (
            <div className="prompt">
              <p><strong>{name(pending.player)}</strong> played {pending.words.join(", ")} for {pending.score}.
                {pending.final && " That was their last tile."}</p>
              {pending.final && <button className="primary" disabled={timeUp} onClick={() => action({ type: "accept" })}>Accept</button>}
              <button disabled={timeUp} onClick={() => action({ type: "challenge" })}>Challenge</button>
            </div>
          )}
          {problem ? <p className="error">{problem}</p>
            : game.result || mustDecide || timeUp ? null
            : exchange ? <p>{canExchange < RACK_SIZE ? `Choose up to ${canExchange} ${canExchange === 1 ? "tile" : "tiles"} to exchange.` : "Choose the tiles to exchange."}</p>
            : preview?.problem ? <p>{preview.problem}</p>
            : preview ? <p className="sr-only">This play scores {preview.score}.</p>
            : <p>{!myTurn ? `${name(game.turn)}'s turn.` : pending ? "Challenge, or make your move." : "Your turn. Drag tiles to the board, or click a square and type."}</p>}
        </div>

        {!game.result && !game.players[game.me].left && <>
          <div className="rack" ref={rack}>
            {inRack.map((t) => (
              <button key={t.id} data-tile={t.id} aria-pressed={selected === t.id || !!exchange?.includes(t.id)}
                aria-label={t.letter === "?" ? "Blank tile" : `Tile ${t.letter}`}
                className={dragged?.id === t.id ? "lifted-out" : ""} onPointerDown={startDrag(t.id)}
                style={aside?.get(t.id) ? { transform: `translateX(${aside.get(t.id)! * drag!.pitch}px)` } : undefined}
                onClick={(e) => e.detail === 0 && clickTile(t.id)}>
                <TileFace letter={t.letter === "?" ? "" : t.letter} blank={t.letter === "?"} />
              </button>
            ))}
          </div>
          <div className="buttons">
            {exchange ? <>
              <button className="primary" disabled={!exchange.length || !canMove}
                onClick={() => { action({ type: "exchange", tiles: exchange.map((id) => tileById(id)!.letter) }); setExchange(null); }}>
                Exchange {exchange.length || ""}
              </button>
              <button onClick={() => setExchange(null)}>Cancel</button>
            </> : <>
              <button className="primary play" disabled={!canMove || mustDecide || !preview || !!preview.problem} onClick={submit}>
                {score === null ? "Play" : <>Play for <b>{score}</b></>}
              </button>
              {draft.length ? <button onClick={() => setDraft([])}>Recall</button>
                : <button onClick={() => setTiles((t) => [...t].sort(() => Math.random() - 0.5))}>Shuffle</button>}
              <button disabled={!canMove || mustDecide || !canExchange}
                onClick={() => { setDraft([]); setSelected(null); setExchange([]); }}>Exchange</button>
              <button disabled={!canMove || mustDecide} onClick={() => confirm("Pass your turn?") && action({ type: "pass" })}>Pass</button>
              {!myTurn && game.moveDeadline !== null && (
                <button className={timeUp ? "primary" : ""} onClick={() => action({ type: "extend" })}>Give {name(game.turn)} {room.settings.extensionSeconds} sec</button>
              )}
            </>}
          </div>
        </>}
      </div>

      <section className="log">
        <h2>Moves</h2>
        <ol>
          {game.log.map((entry, i) => (
            <li key={i}>
              {describe(entry, name)}
              {entry.type === "challenge" && entry.definitions && <Definitions words={entry.definitions} wordList={wordList} />}
            </li>
          )).reverse()}
        </ol>
      </section>

      {dragged && drag && (
        <div className="drag" ref={float} style={{ width: drag.width, height: TILE_HEIGHT }}>
          <div style={drag.style}>
            <TileFace letter={dragged.letter === "?" ? draft.find((d) => d.tile === dragged.id)?.letter ?? "" : dragged.letter} blank={dragged.letter === "?"} />
          </div>
        </div>
      )}
      {blankAt && (
        <Dialog title="Choose a letter for the blank" onClose={() => setBlankAt(null)}>
          <div className="letters">
            {LETTERS.map((l) => <button key={l} onClick={() => { place(blankAt.tile, blankAt.cell, l); setBlankAt(null); }}>{l}</button>)}
          </div>
        </Dialog>
      )}
      {panel === "bag" && <Dialog title="Bag" onClose={() => setPanel(null)}><BagContents game={game} /></Dialog>}
      {panel === "words" && room.twoLetterWords && (
        <Dialog title="2-letter words" onClose={() => setPanel(null)}>
          <TwoLetterWords words={room.twoLetterWords} byLast={wordsByLast} onChange={setWordsByLast} />
        </Dialog>
      )}
      {panel === "rules" && (
        <Dialog title={`Rules: ${room.rulesetName}`} onClose={() => setPanel(null)}>
          <SettingsList settings={room.settings} />
          <h3>On your turn</h3>
          <p>Play tiles, exchange tiles, or pass. Tiles go in one row or column and must connect to the board. The first play covers the center square. Every word formed is scored, and using all 7 tiles earns 50 extra points.</p>
          {room.settings.challenge !== "none" && <>
            <h3>Challenging</h3>
            <p>Invalid words stand unless they're challenged. On your turn, you can challenge the play just before yours until you make your own move. If any word is invalid, the play is undone, the tiles drawn go back in the bag, and that player's turn is over.</p>
            {room.settings.showDefinitions && <DefinitionCredit />}
          </>}
          <h3>Ending</h3>
          <p>
            The game ends when someone uses their last tile with the bag empty, or after 3 scoreless turns in a row per player.{" "}
            {opponents.length === 1 ? "Going out earns double the value of your opponent's remaining tiles." : "Everyone else loses the value of their remaining tiles, and the player who went out gains the total."}{" "}
            If the game ends on scoreless turns, everyone loses the value of their own tiles.
          </p>
        </Dialog>
      )}
    </div>
  );
}

function BagContents({ game }: { game: GameView }) {
  const unseen = unseenTiles(game.board, game.rack);
  const elsewhere = unseen.length - game.bagCount;
  return (
    <>
      <p><strong>{game.bagCount} {game.bagCount === 1 ? "tile" : "tiles"} left in the bag.</strong></p>
      <p className="hint">
        Below are all {unseen.length} tiles that aren't on the board or in your hand: the bag plus {elsewhere} held by {game.players.length === 2 ? "your opponent" : "other players"}.
      </p>
      <ul className="tile-counts">
        {[...LETTERS, "?"].map((l) => {
          const count = unseen.filter((t) => t === l).length;
          return (
            <li key={l} className={count ? "" : "none"} aria-label={`${l === "?" ? "Blank" : l}: ${count}`}>
              <TileFace letter={l === "?" ? "" : l} blank={l === "?"} /><span>{count}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** The server's time, updated often enough for a clock. */
function useServerNow(clockOffset: number, ticking = true) {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!ticking) return;
    const timer = setInterval(() => redraw((n) => n + 1), 250);
    return () => clearInterval(timer);
  }, [ticking]);
  // Read on every draw, because a time kept from the last tick would be behind when a new clock starts.
  return Date.now() + clockOffset;
}

/** Whether the current player is out of time for this move. Opponents can then still add more for a few seconds. */
function useTimeUp(moveDeadline: number | null, clockOffset: number) {
  const [timeUp, setTimeUp] = useState(false);
  useLayoutEffect(() => {
    const left = moveDeadline === null ? Infinity : moveDeadline - clockOffset - Date.now();
    setTimeUp(left <= 0);
    if (left <= 0 || left === Infinity) return;
    const timer = setTimeout(() => setTimeUp(true), left);
    return () => clearTimeout(timer);
  }, [moveDeadline, clockOffset]);
  return timeUp;
}

function Countdown({ to, clockOffset }: { to: number; clockOffset: number }) {
  return <span className="clock over" role="timer">{formatTime(Math.max(0, to - useServerNow(clockOffset)))}</span>;
}

function Scoreboard({ room, game, clockOffset }: { room: RoomView; game: GameView; clockOffset: number }) {
  const serverNow = useServerNow(clockOffset, !game.result);
  const moveLeft = game.moveDeadline === null ? null : Math.max(0, game.moveDeadline - serverNow);
  const moveClock = moveLeft !== null && <span className={`clock ${moveLeft ? "" : "over"}`}>{formatTime(moveLeft)}</span>;
  const s = room.settings;
  // With two players and an empty bag, the unseen tiles are exactly the opponent's rack.
  const known = s.showOpponentTiles && !game.result && game.players.length === 2 && game.bagCount === 0
    ? unseenTiles(game.board, game.rack) : null;
  return (
    <ul className="players">
      {game.players.map((p, i) => {
        const current = !game.result && game.turn === i;
        // The total clock stops once time for the move runs out.
        const used = p.usedMs + (current ? Math.max(0, Math.min(serverNow, game.moveDeadline ?? Infinity) - game.turnStartedAt) : 0);
        const left = s.totalMinutes * 60_000 - used;
        const member = room.members.find((m) => m.id === p.id);
        return (
          <li key={p.id} className={`${current ? "current" : ""} ${p.left ? "gone" : ""}`} aria-current={current || undefined}>
            <div>
              <span className="name">{p.name}{i === game.me && " (you)"}</span>
              <span className="detail">
                {p.left ? (p.left === "time" ? "Out of time" : "Resigned") : member?.online ? `${p.tiles} ${p.tiles === 1 ? "tile" : "tiles"}` : <span className="offline">Offline</span>}
              </span>
            </div>
            <div>
              <span className="score">{p.score} <small>{Math.abs(p.score) === 1 ? "pt" : "pts"}</small></span>
              {s.clock !== "move" ? <span className={`clock ${left < 0 ? "over" : ""}`}>{formatTime(left)}</span> : current && moveClock}
            </div>
            {s.clock === "both" && current && <div><span className="detail">This move</span>{moveClock}</div>}
            {known && i !== game.me && (
              <div className="known" role="img" aria-label={`Holding ${known.map((t) => (t === "?" ? "blank" : t)).join(", ")}`}>
                {known.map((t, n) => <TileFace key={n} letter={t === "?" ? "" : t} blank={t === "?"} />)}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
