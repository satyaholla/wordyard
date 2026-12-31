import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { MAX_FILE_LENGTH } from "../shared/gamefile";
import { BUILT_IN_RULESETS, DEFAULT_SETTINGS, WORD_LISTS, type Settings } from "../shared/settings";
import type { Review } from "../shared/view";
import { api, APP_NAME, type LobbyGame, type Me, type Ruleset } from "./api";
import { RulesetFields } from "./RulesetFields";
import { Dialog, ErrorText, SettingsList } from "./ui";

type Open =
  | { type: "host" }
  | { type: "view"; name: string; settings: Settings }
  | { type: "edit"; id: string | null; name: string; settings: Settings };

const summary = (s: Settings) =>
  [
    WORD_LISTS[s.wordList],
    s.clock !== "move" && `${s.totalMinutes} min each`,
    s.clock !== "total" && `${s.moveSeconds} sec per move`,
    { double: "double challenge", points: `${s.penaltyPoints}-point challenge`, none: "no challenges" }[s.challenge],
  ].filter(Boolean).join(", ");

export function Lobby({ me, go, onReview, onSignOut }: { me: Me; go: (to: string) => void; onReview: (r: Review) => void; onSignOut: () => void }) {
  const [games, setGames] = useState<LobbyGame[] | null>(null);
  const [rulesets, setRulesets] = useState<Ruleset[]>([]);
  const [open, setOpen] = useState<Open | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadRulesets = useCallback(() => api<Ruleset[]>("GET", "rulesets").then(setRulesets, (e) => setError(e.message)), []);
  useEffect(() => { loadRulesets(); }, [loadRulesets]);
  useEffect(() => {
    const load = () => {
      if (document.hidden) return;
      api<LobbyGame[]>("GET", "lobby").then((g) => { setGames(g); setError(null); }, (e) => setError(e.message));
    };
    load();
    const timer = setInterval(load, 4000);
    document.addEventListener("visibilitychange", load);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, []);

  const wordList = me.wordLists.includes("nwl") ? "nwl" : me.wordLists[0];
  const builtIns = BUILT_IN_RULESETS.map((r) => ({ ...r, settings: { ...r.settings, wordList } }));
  const mine = games?.filter((g) => g.mine) ?? [];
  const others = games?.filter((g) => !g.mine) ?? [];

  const row = (g: LobbyGame) => (
    <li key={g.id}>
      <div className="grow">
        <strong>{g.players.join(", ")}</strong>
        <span>{g.rulesetName}: {summary(g.settings)}</span>
      </div>
      <span className="count">{g.players.length} of {g.maxPlayers} players{g.hasPassword && ", password"}</span>
      <button onClick={() => setOpen({ type: "view", name: g.rulesetName, settings: g.settings })}>Rules</button>
      <button className="primary" onClick={() => go(`/game/${g.id}`)}>{g.mine ? "Return" : "Join"}</button>
    </li>
  );

  return (
    <>
      <header className="topbar">
        <strong className="brand">{APP_NAME}</strong>
        <span>{me.user!.name}</span>
        <button className="quiet" onClick={onSignOut}>Sign out</button>
      </header>
      <main className="lobby">
        <ErrorText>{error}</ErrorText>
        {mine.length > 0 && <section><h2>Your games</h2><ul className="rows">{mine.map(row)}</ul></section>}
        <section>
          <div className="heading">
            <h2>Open games</h2>
            <button className="primary" onClick={() => setOpen({ type: "host" })}>Host a game</button>
          </div>
          {others.length > 0 ? <ul className="rows">{others.map(row)}</ul>
            : <p className="hint">{games ? "No one else is waiting for players. Host a game and send your friends the link." : "Loading…"}</p>}
        </section>
        <ReviewGame onReview={onReview} />
        <section>
          <div className="heading">
            <h2>Rulesets</h2>
            <button onClick={() => setOpen({ type: "edit", id: null, name: "", settings: { ...DEFAULT_SETTINGS, wordList } })}>New ruleset</button>
          </div>
          <ul className="rows">
            {rulesets.map((r) => (
              <li key={r.id}>
                <div className="grow"><strong>{r.name}</strong><span>{summary(r.settings)}</span></div>
                <button onClick={() => setOpen({ type: "edit", ...r })}>Edit</button>
                <button onClick={() => setOpen({ type: "edit", id: null, name: `${r.name} copy`.slice(0, 40), settings: r.settings })}>Duplicate</button>
                <button onClick={() => confirm(`Delete "${r.name}"?`) && api("DELETE", `rulesets/${r.id}`).then(loadRulesets, (e) => setError(e.message))}>Delete</button>
              </li>
            ))}
            {builtIns.map((r) => (
              <li key={r.name}>
                <div className="grow"><strong>{r.name}</strong><span>{summary(r.settings)}</span></div>
                <span className="count">Built in</span>
                <button onClick={() => setOpen({ type: "view", ...r })}>Rules</button>
              </li>
            ))}
          </ul>
        </section>
      </main>
      {open?.type === "view" && (
        <Dialog title={open.name} onClose={() => setOpen(null)}>
          <SettingsList settings={open.settings} />
          <button onClick={() => setOpen({ type: "edit", id: null, name: open.name, settings: open.settings })}>Save a copy</button>
        </Dialog>
      )}
      {open?.type === "edit" && (
        <EditRuleset me={me} initial={open} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); loadRulesets(); }} />
      )}
      {open?.type === "host" && <HostGame me={me} builtIns={builtIns} rulesets={rulesets} onClose={() => setOpen(null)} go={go} />}
    </>
  );
}

function ReviewGame({ onReview }: { onReview: (r: Review) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      // A character takes up to 4 bytes. This avoids reading something huge.
      if (file.size > MAX_FILE_LENGTH * 4) throw new Error("This isn't a Wordyard game file.");
      onReview(await api<Review>("POST", "review", { file: await file.text() }));
    } catch (x) {
      setError((x as Error).message);
      setBusy(false);
      // Otherwise choosing the same file again does nothing.
      if (input.current) input.current.value = "";
    }
  };
  return (
    <section>
      <div className="heading">
        <h2>Review a game</h2>
        <button disabled={busy} onClick={() => input.current!.click()}>{busy ? "Opening…" : "Upload a game"}</button>
        <input ref={input} type="file" hidden accept=".txt,text/plain" aria-label="Game file" onChange={upload} />
      </div>
      <p className="hint">When a game ends, you can download it from the results. Upload that file here to replay it.</p>
      <ErrorText>{error}</ErrorText>
    </section>
  );
}

function EditRuleset({ me, initial, onClose, onSaved }: {
  me: Me; initial: { id: string | null; name: string; settings: Settings }; onClose: () => void; onSaved: () => void;
}) {
  const [name, setName] = useState(initial.name);
  const [settings, setSettings] = useState(initial.settings);
  const [error, setError] = useState<string | null>(null);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const request = initial.id ? api("PUT", `rulesets/${initial.id}`, { name, settings }) : api("POST", "rulesets", { name, settings });
    request.then(onSaved, (x) => setError(x.message));
  };
  return (
    <Dialog title={initial.id ? "Edit ruleset" : "New ruleset"} onClose={onClose}>
      <form onSubmit={save}>
        <label>Name<input required maxLength={40} value={name} onChange={(e) => setName(e.target.value)} /></label>
        <RulesetFields value={settings} onChange={setSettings} wordLists={me.wordLists} />
        <ErrorText>{error}</ErrorText>
        <button className="primary">Save ruleset</button>
      </form>
    </Dialog>
  );
}

function HostGame({ me, builtIns, rulesets, onClose, go }: {
  me: Me; builtIns: { name: string; settings: Settings }[]; rulesets: Ruleset[]; onClose: () => void; go: (to: string) => void;
}) {
  const choices = [...builtIns, ...rulesets];
  const [choice, setChoice] = useState(0);
  const [settings, setSettings] = useState(choices[0].settings);
  const [maxPlayers, setMaxPlayers] = useState(2);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const changed = JSON.stringify(settings) !== JSON.stringify(choices[choice].settings);
  const name = choices[choice].name;

  const host = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const rulesetName = changed ? `${name.slice(0, 29)} (adjusted)` : name;
    api<{ id: string }>("POST", "games", { settings, rulesetName, maxPlayers, password })
      .then(({ id }) => go(`/game/${id}`), (x) => { setError(x.message); setBusy(false); });
  };
  const option = (r: { name: string }, i: number) => <option key={i} value={i}>{r.name}</option>;
  return (
    <Dialog title="Host a game" onClose={onClose}>
      <form onSubmit={host}>
        <div className="fields">
          <label>Players
            <select value={maxPlayers} onChange={(e) => setMaxPlayers(+e.target.value)}>
              {[2, 3, 4].map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <label>Password (optional)
            <input maxLength={100} autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
          <label>Ruleset
            <select value={choice} onChange={(e) => { setChoice(+e.target.value); setSettings(choices[+e.target.value].settings); }}>
              {rulesets.length > 0 && <optgroup label="Yours">{rulesets.map((r, i) => option(r, i + builtIns.length))}</optgroup>}
              <optgroup label="Built in">{builtIns.map(option)}</optgroup>
            </select>
          </label>
        </div>
        <p className="hint">{summary(settings)}</p>
        <details>
          <summary>Adjust rules for this game</summary>
          <RulesetFields value={settings} onChange={setSettings} wordLists={me.wordLists} />
        </details>
        <ErrorText>{error}</ErrorText>
        <button className="primary" disabled={busy}>Host game</button>
      </form>
    </Dialog>
  );
}
