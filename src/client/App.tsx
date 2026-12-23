import { useCallback, useEffect, useState } from "react";
import { api, APP_NAME, type Me } from "./api";
import { Lobby } from "./Lobby";
import { GamePage } from "./GamePage";
import { ErrorText } from "./ui";

export function App() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState(location.pathname);

  const load = useCallback(() => {
    setError(null);
    api<Me>("GET", "me").then(setMe, (e) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    const onPop = () => setPath(location.pathname);
    addEventListener("popstate", onPop);
    return () => removeEventListener("popstate", onPop);
  }, []);
  const go = useCallback((to: string) => {
    history.pushState(null, "", to);
    setPath(to);
    scrollTo(0, 0);
  }, []);

  if (error) return <main className="center"><ErrorText>{error}</ErrorText><button onClick={load}>Try again</button></main>;
  if (!me) return <main className="center">Loading…</main>;
  if (!me.user) return <Login me={me} onDone={load} />;

  const gameId = path.match(/^\/game\/(\w+)$/)?.[1];
  if (gameId) return <GamePage key={gameId} id={gameId} userId={me.user.id} go={go} />;
  return <Lobby me={me} go={go} onSignOut={() => api("POST", "logout").then(load, (e) => setError(e.message))} />;
}

function Login({ me, onDone }: { me: Me; onDone: () => void }) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="center login">
      <h1 className="wordmark" aria-label={APP_NAME}>{[...APP_NAME.toUpperCase()].map((c, i) => <span key={i} className="tile">{c}</span>)}</h1>
      {me.devLogin ? (
        <form onSubmit={(e) => { e.preventDefault(); api("POST", "dev-login", { name }).then(onDone, (x) => setError(x.message)); }}>
          <label>Your name<input autoFocus maxLength={20} required value={name} onChange={(e) => setName(e.target.value)} /></label>
          <button className="primary">Sign in</button>
          <p className="hint">This is the local test sign-in. The same name always signs in as the same player.</p>
          <ErrorText>{error}</ErrorText>
        </form>
      ) : <p>Sign-in isn't set up yet.</p>}
    </main>
  );
}
