import { useCallback, useEffect, useState } from "react";
import { api, type GameInfo } from "./api";
import { downloadGame } from "./download";
import { Game } from "./Game";
import { RoomReplay } from "./RoomReplay";
import { ErrorText, SettingsList } from "./ui";
import { useRoom } from "./useRoom";

interface Props { id: string; userId: string; go: (to: string) => void }

export function GamePage({ id, userId, go }: Props) {
  const [info, setInfo] = useState<GameInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const load = useCallback(() => {
    setError(null);
    api<GameInfo>("GET", `games/${id}`).then(setInfo, (e) => setError(e.message));
  }, [id]);
  useEffect(load, [load]);
  const back = <button onClick={() => go("/")}>Back to lobby</button>;

  if (!info) return <main className="center">{error ? <><ErrorText>{error}</ErrorText>{back}</> : "Loading…"}</main>;
  if (info.member) return <Room id={id} userId={userId} go={go} />;
  const full = info.players.length >= info.maxPlayers;
  return (
    <main className="center card">
      <h1>{info.players[0]}'s game</h1>
      <p>{info.players.length} of {info.maxPlayers} players: {info.players.join(", ")}</p>
      <h2>{info.rulesetName}</h2>
      <SettingsList settings={info.settings} />
      {info.status !== "waiting" || full ? <p>{info.status === "waiting" ? "This game is full." : "This game has already started."}</p> : (
        <form onSubmit={(e) => { e.preventDefault(); api("POST", `games/${id}/join`, { password }).then(load, (x) => setError(x.message)); }}>
          {info.hasPassword && <label>Password<input autoFocus required autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} /></label>}
          <ErrorText>{error}</ErrorText>
          <button className="primary">Join game</button>
        </form>
      )}
      {back}
    </main>
  );
}

function Room({ id, userId, go }: Props) {
  const live = useRoom(id, useCallback(() => go("/"), [go]));
  const { room, connected, error, send } = live;
  const [copied, setCopied] = useState(false);
  // A game goes straight to its replay once it's over. Closing that shows the results.
  const [replaying, setReplaying] = useState(true);
  if (!room) return <main className="center">Connecting…</main>;
  const { game } = room;
  if (game?.history && replaying) {
    const { history } = game;
    return (
      <RoomReplay live={live} room={room} userId={userId} settings={room.settings} game={game} history={history} twoLetterWords={room.twoLetterWords}
        loadBest={() => api("GET", `games/${id}/best`)} onClose={() => setReplaying(false)} onDownload={() => downloadGame(room, game, history)} />
    );
  }
  if (game) return <Game live={live} room={room} game={game} go={go} onReplay={() => setReplaying(true)} />;

  const isHost = room.hostId === userId;
  return (
    <main className="center card">
      <h1>Waiting for players</h1>
      <ul className="members">
        {room.members.map((m) => <li key={m.id}>{m.name}{m.id === room.hostId && " (host)"}{!m.online && <span className="offline">Offline</span>}</li>)}
        {Array.from({ length: room.maxPlayers - room.members.length }, (_, i) => <li key={i} className="empty">Open seat</li>)}
      </ul>
      <label>Invite link
        <span className="copy">
          <input readOnly value={location.href} onFocus={(e) => e.target.select()} />
          <button onClick={() => navigator.clipboard.writeText(location.href).then(() => setCopied(true), () => {})}>{copied ? "Copied" : "Copy"}</button>
        </span>
      </label>
      {room.hasPassword && <p className="hint">Your friends will also need the password.</p>}
      <p>The game starts when every seat is taken.</p>
      <ErrorText>{connected ? error?.message ?? null : "Reconnecting…"}</ErrorText>
      <div className="buttons">
        {isHost && room.members.length >= 2 && <button className="primary" onClick={() => send({ type: "start" })}>Start now with {room.members.length}</button>}
        <button onClick={() => go("/")}>Back to lobby</button>
        <button onClick={() => send({ type: "leave" })}>Leave game</button>
      </div>
      <h2>{room.rulesetName}</h2>
      <SettingsList settings={room.settings} />
    </main>
  );
}
