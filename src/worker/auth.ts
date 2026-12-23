export interface User { id: string; name: string }

const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const COOKIE = "session";

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const readToken = (request: Request) =>
  request.headers.get("Cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([0-9a-f]{64})`))?.[1] ?? null;

function cookie(request: Request, token: string, maxAge: number) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export async function currentUser(request: Request, env: Env): Promise<User | null> {
  const token = readToken(request);
  if (!token) return null;
  return env.DB.prepare(
    "SELECT users.id, users.name FROM sessions JOIN users ON users.id = sessions.user_id WHERE token_hash = ? AND expires_at > ?",
  ).bind(await sha256(token), Date.now()).first<User>();
}

/** Finds or creates the user for a login identity, and returns the session cookie. */
export async function signIn(request: Request, env: Env, subject: string, name: string): Promise<string> {
  const now = Date.now();
  await env.DB.prepare("INSERT INTO users (id, subject, name, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (subject) DO NOTHING")
    .bind(crypto.randomUUID(), subject, name, now).run();
  const token = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) SELECT ?, id, ? FROM users WHERE subject = ?")
      .bind(await sha256(token), now + SESSION_MS, subject),
  ]);
  return cookie(request, token, SESSION_MS / 1000);
}

export async function signOut(request: Request, env: Env): Promise<string> {
  const token = readToken(request);
  if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
  return cookie(request, "", 0);
}
