import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { BONUSES, CENTER, LETTER_VALUES, RACK_SIZE, SIZE, unseenTiles } from "../shared/board";
import type { Action, LogEntry } from "../shared/engine";
import { evaluate } from "../shared/placement";
import type { GameView, RoomView } from "../shared/view";
import { Dialog, SettingsList } from "./ui";
import type { useRoom } from "./useRoom";

interface RackTile { id: number; letter: string }
interface Draft { tile: number; cell: number; letter: string; blank: boolean }
interface Drag { tile: number; startX: number; startY: number; x: number; y: number; moved: boolean }

const BONUS_LABEL = { TW: "3W", DW: "2W", TL: "3L", DL: "2L" };
const LETTERS = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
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

export function Game({ live, room, game, go }: {
  live: ReturnType<typeof useRoom>; room: RoomView; game: GameView; go: (to: string) => void;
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
  const opponents = game.players.filter((_, i) => i !== game.me);
  const name = (i: number) => (i === game.me ? "You" : game.players[i].name);

  const rackKey = [...game.rack].sort().join("");
  useEffect(() => setTiles((t) => reconcile(t, game.rack)), [rackKey]);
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
    if (myTurn && !mustDecide && preview && !preview.problem)
      action({ type: "play", placements: draft.map(({ cell, letter, blank }) => ({ cell, letter, blank })) });
  };

  const clickTile = (id: number) => {
    if (exchange) return setExchange(exchange.includes(id) ? exchange.filter((t) => t !== id) : [...exchange, id]);
    if (draft.some((d) => d.tile === id)) return recall(id);
    setSelected(selected === id ? null : id);
  };
  const clickCell = (cell: number) => {
    if (game.board[cell]) return;
    if (selected !== null) return place(selected, cell);
    setCursor((c) => (c?.cell === cell ? { cell, down: !c.down } : { cell, down: c?.down ?? false }));
  };

  const drop = (d: Drag) => {
    const target = document.elementFromPoint(d.x, d.y);
    const cell = target?.closest<HTMLElement>("[data-cell]");
    if (cell) return place(d.tile, Number(cell.dataset.cell));
    if (!target?.closest("[data-rack]")) return;
    recall(d.tile);
    const over = Number(target.closest<HTMLElement>("[data-tile]")?.dataset.tile);
    setTiles((all) => {
      const from = all.findIndex((t) => t.id === d.tile);
      const to = all.findIndex((t) => t.id === over);
      const next = [...all];
      const [moved] = next.splice(from, 1);
      next.splice(to < 0 ? next.length : to, 0, moved);
      return next;
    });
  };
  const latest = useRef({ drop, clickTile });
  latest.current = { drop, clickTile };
  const dragging = drag !== null;
  const dragRef = useRef<Drag | null>(null);
  useEffect(() => {
    if (!dragging) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const moved = d.moved || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 6;
      dragRef.current = { ...d, x: e.clientX, y: e.clientY, moved };
      setDrag(dragRef.current);
    };
    const end = (e: PointerEvent) => {
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d || e.type === "pointercancel") return;
      if (d.moved) latest.current.drop({ ...d, x: e.clientX, y: e.clientY });
      else latest.current.clickTile(d.tile);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", end);
    addEventListener("pointercancel", end);
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", end);
      removeEventListener("pointercancel", end);
    };
  }, [dragging]);
  const startDrag = (tile: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.target as Element).releasePointerCapture?.(e.pointerId);
    dragRef.current = { tile, startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, moved: false };
    setDrag(dragRef.current);
  };

  // Typing: click a square, then type. Clicking it again switches direction.
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || panel || blankAt || exchange || game.result) return;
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

  const dragged = drag?.moved ? tileById(drag.tile) : null;
  const problem = !connected ? "Reconnecting…" : error?.message ?? null;
  const pending = game.pending;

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

      <div className="table">
        <div className="board" role="group" aria-label="Board">
          {BONUSES.map((bonus, cell) => {
            const played = game.board[cell];
            const mine = draft.find((d) => d.cell === cell);
            const label = `Row ${Math.floor(cell / SIZE) + 1}, column ${(cell % SIZE) + 1}`;
            return (
              <div key={cell} data-cell={cell} className={`cell ${bonus ?? ""}`} onClick={() => !mine && clickCell(cell)}
                aria-label={played || mine ? `${label}: ${(played ?? mine)!.letter}` : label}>
                {played ? <TileFace letter={played.letter} blank={played.blank} className={game.lastPlay.includes(cell) ? "latest" : ""} />
                  : mine ? <TileFace letter={mine.letter} blank={mine.blank} className={`draft ${dragged?.id === mine.tile ? "ghosted" : ""}`} onPointerDown={startDrag(mine.tile)} />
                  : cursor?.cell === cell ? <span className="cursor">{cursor.down ? "↓" : "→"}</span>
                  : bonus && <span className="bonus">{cell === CENTER ? "★" : BONUS_LABEL[bonus]}</span>}
              </div>
            );
          })}
        </div>

        <div className="status" aria-live="polite">
          {game.result && <Outcome game={game} name={name} />}
          {pending && myTurn && (
            <div className="prompt">
              <p><strong>{name(pending.player)}</strong> played {pending.words.join(", ")} for {pending.score}.
                {pending.final && " That was their last tile."}</p>
              {pending.final && <button className="primary" onClick={() => action({ type: "accept" })}>Accept</button>}
              <button onClick={() => action({ type: "challenge" })}>Challenge</button>
            </div>
          )}
          {problem ? <p className="error">{problem}</p>
            : game.result || mustDecide ? null
            : exchange ? <p>Choose the tiles to exchange.</p>
            : preview ? <p>{preview.problem ?? <>This play scores <strong>{preview.score}</strong>.</>}</p>
            : <p>{!myTurn ? `${name(game.turn)}'s turn.` : pending ? "Challenge, or make your move." : "Your turn. Drag tiles to the board, or click a square and type."}</p>}
        </div>

        {!game.result && !game.players[game.me].left && <>
          <div className="rack" data-rack>
            {inRack.map((t) => (
              <button key={t.id} data-tile={t.id} aria-pressed={selected === t.id || !!exchange?.includes(t.id)}
                aria-label={t.letter === "?" ? "Blank tile" : `Tile ${t.letter}`}
                className={dragged?.id === t.id ? "ghosted" : ""} onPointerDown={startDrag(t.id)}
                onClick={(e) => e.detail === 0 && clickTile(t.id)}>
                <TileFace letter={t.letter === "?" ? "" : t.letter} blank={t.letter === "?"} />
              </button>
            ))}
          </div>
          <div className="buttons">
            {exchange ? <>
              <button className="primary" disabled={!exchange.length || !myTurn}
                onClick={() => { action({ type: "exchange", tiles: exchange.map((id) => tileById(id)!.letter) }); setExchange(null); }}>
                Exchange {exchange.length || ""}
              </button>
              <button onClick={() => setExchange(null)}>Cancel</button>
            </> : <>
              <button className="primary" disabled={!myTurn || mustDecide || !preview || !!preview.problem} onClick={submit}>Play</button>
              {draft.length ? <button onClick={() => setDraft([])}>Recall</button>
                : <button onClick={() => setTiles((t) => [...t].sort(() => Math.random() - 0.5))}>Shuffle</button>}
              <button disabled={!myTurn || mustDecide || game.bagCount < RACK_SIZE}
                onClick={() => { setDraft([]); setSelected(null); setExchange([]); }}>Exchange</button>
              <button disabled={!myTurn || mustDecide} onClick={() => confirm("Pass your turn?") && action({ type: "pass" })}>Pass</button>
              {!myTurn && game.moveDeadline !== null && (
                <button onClick={() => action({ type: "extend" })}>Give {name(game.turn)} {room.settings.extensionSeconds} sec</button>
              )}
            </>}
          </div>
        </>}
      </div>

      <section className="log">
        <h2>Moves</h2>
        <ol>{game.log.map((entry, i) => <li key={i}>{describe(entry, name)}</li>).reverse()}</ol>
      </section>

      {dragged && drag && (
        <div className="drag" style={{ left: drag.x, top: drag.y }}><TileFace letter={dragged.letter === "?" ? "" : dragged.letter} blank={dragged.letter === "?"} /></div>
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
          <p>Play tiles, exchange tiles, or pass. Tiles go in one row or column and must connect to the board. The first play covers the center square. Every word formed is scored, and using all 7 tiles earns 50 extra points. You can exchange only while the bag has at least 7 tiles.</p>
          {room.settings.challenge !== "none" && <>
            <h3>Challenging</h3>
            <p>Invalid words stand unless they're challenged. On your turn, you can challenge the play just before yours until you make your own move. If any word is invalid, the play is undone, the tiles drawn go back in the bag, and that player's turn is over.</p>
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

function TileFace({ letter, blank, className = "", onPointerDown }: {
  letter: string; blank: boolean; className?: string; onPointerDown?: (e: ReactPointerEvent) => void;
}) {
  return (
    <span className={`tile ${blank ? "blank" : ""} ${className}`} onPointerDown={onPointerDown}>
      {letter}{!blank && <sub>{LETTER_VALUES[letter]}</sub>}
    </span>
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

function TwoLetterWords({ words, byLast, onChange }: { words: string[]; byLast: boolean; onChange: (byLast: boolean) => void }) {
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

function Scoreboard({ room, game, clockOffset }: { room: RoomView; game: GameView; clockOffset: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (game.result) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [!!game.result]);
  const serverNow = now + clockOffset;
  const s = room.settings;
  // With two players and an empty bag, the unseen tiles are exactly the opponent's rack.
  const known = s.showOpponentTiles && !game.result && game.players.length === 2 && game.bagCount === 0
    ? unseenTiles(game.board, game.rack) : null;
  return (
    <ul className="players">
      {game.players.map((p, i) => {
        const current = !game.result && game.turn === i;
        const used = p.usedMs + (current ? Math.max(0, serverNow - game.turnStartedAt) : 0);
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
              {s.clock !== "move" && <span className={`clock ${left < 0 ? "over" : ""}`}>{formatTime(left)}</span>}
            </div>
            {current && game.moveDeadline !== null && (
              <span className="move-clock">{formatTime(Math.max(0, game.moveDeadline - serverNow))} left this move</span>
            )}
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

function formatTime(ms: number): string {
  // Round so a countdown reads 0:01 until it really ends, and overtime counts up from 0:00.
  const seconds = ms >= 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000);
  return `${ms < 0 ? "-" : ""}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function Outcome({ game, name }: { game: GameView; name: (i: number) => string }) {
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

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

function describe(e: LogEntry, name: (i: number) => string): string {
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
