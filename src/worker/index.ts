import { MAX_FILE_LENGTH } from "../shared/gamefile";
import { parseSettings, upgradeSettings } from "../shared/settings";
import { currentUser, signIn, signOut, type User } from "./auth";
import { installedLists } from "./words";
export { GameRoom } from "./room";

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

const MAX_RULESETS = 50;

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      return await route(request, env, url);
    } catch (e) {
      if (e instanceof HttpError) return Response.json({ error: e.message }, { status: e.status });
      console.error(e);
      return Response.json({ error: "Something went wrong. Please try again." }, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;

async function route(request: Request, env: Env, url: URL): Promise<Response> {
  const upgrade = request.headers.get("Upgrade") === "websocket";
  // Block other websites from acting with a visitor's cookie.
  if ((request.method !== "GET" || upgrade) && request.headers.get("Origin") !== url.origin)
    throw new HttpError(403, "Cross-site request blocked.");

  const [resource, id, sub] = url.pathname.slice("/api/".length).split("/");
  const key = [request.method, resource, id && ":id", sub].filter(Boolean).join(" ");
  const user = await currentUser(request, env);

  if (key === "GET me") return Response.json({ user, devLogin: !!env.DEV_LOGIN, wordLists: installedLists });
  if (key === "POST dev-login" && env.DEV_LOGIN) {
    const name = text((await body(request)).name, "Name", 20);
    return Response.json({}, { headers: { "Set-Cookie": await signIn(request, env, `dev:${name.toLowerCase()}`, name) } });
  }
  if (key === "POST logout") return Response.json({}, { headers: { "Set-Cookie": await signOut(request, env) } });
  if (!user) throw new HttpError(401, "Please sign in.");

  switch (key) {
    case "GET lobby": return Response.json(await lobby(env, user));
    case "POST games": return Response.json({ id: await createGame(env, user, await body(request)) });
    case "GET games :id": {
      const info = await room(env, id).info(user.id);
      if (!info) throw new HttpError(404, "This game no longer exists.");
      return Response.json(info);
    }
    case "GET games :id best": {
      const best = await room(env, id).bestPlays(user.id);
      if (!best) throw new HttpError(404, "There's no replay for this game.");
      return Response.json(best);
    }
    case "POST games :id join": {
      const { password } = await body(request);
      const result = await room(env, id).join(user, typeof password === "string" ? password.slice(0, 100) : "");
      if (!result.ok) throw new HttpError(result.status, result.error);
      return Response.json({});
    }
    case "GET games :id ws": {
      if (!upgrade) throw new HttpError(426, "Expected a WebSocket.");
      const headers = new Headers(request.headers);
      headers.set("X-User-Id", user.id);
      return room(env, id).fetch(new Request(request, { headers }));
    }
    case "POST review": {
      const { file } = await body(request);
      if (typeof file !== "string" || file.length > MAX_FILE_LENGTH) throw new HttpError(400, "This isn't a Wordyard game file.");
      const result = await room(env, `review-${user.id}`).review(file);
      if (!result.ok) throw new HttpError(400, result.error);
      return Response.json(result.review);
    }
    case "GET rulesets": {
      const { results } = await env.DB.prepare("SELECT id, name, settings FROM rulesets WHERE user_id = ? ORDER BY created_at")
        .bind(user.id).all<{ id: string; name: string; settings: string }>();
      return Response.json(results.map((r) => ({ ...r, settings: upgradeSettings(JSON.parse(r.settings)) })));
    }
    case "POST rulesets": {
      const { name, settings } = ruleset(await body(request));
      const newId = crypto.randomUUID();
      const { meta } = await env.DB.prepare(
        `INSERT INTO rulesets (id, user_id, name, settings, created_at)
         SELECT ?1, ?2, ?3, ?4, ?5 WHERE (SELECT COUNT(*) FROM rulesets WHERE user_id = ?2) < ?6`,
      ).bind(newId, user.id, name, settings, Date.now(), MAX_RULESETS).run();
      if (!meta.changes) throw new HttpError(409, `You can save up to ${MAX_RULESETS} rulesets.`);
      return Response.json({ id: newId });
    }
    case "PUT rulesets :id": {
      const { name, settings } = ruleset(await body(request));
      const { meta } = await env.DB.prepare("UPDATE rulesets SET name = ?, settings = ? WHERE id = ? AND user_id = ?")
        .bind(name, settings, id, user.id).run();
      if (!meta.changes) throw new HttpError(404, "Ruleset not found.");
      return Response.json({});
    }
    case "DELETE rulesets :id":
      await env.DB.prepare("DELETE FROM rulesets WHERE id = ? AND user_id = ?").bind(id, user.id).run();
      return Response.json({});
  }
  throw new HttpError(404, "Not found.");
}

const room = (env: Env, id: string) => env.ROOMS.get(env.ROOMS.idFromName(id));

async function body(request: Request): Promise<Record<string, unknown>> {
  const data = await request.json().catch(() => null);
  if (typeof data !== "object" || data === null) throw new HttpError(400, "Invalid request.");
  return data as Record<string, unknown>;
}

function text(value: unknown, label: string, max: number): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s) throw new HttpError(400, `${label} is required.`);
  if (s.length > max) throw new HttpError(400, `${label} can be up to ${max} characters.`);
  return s;
}

function ruleset(data: Record<string, unknown>) {
  const settings = parseSettings(data.settings);
  if (typeof settings === "string") throw new HttpError(400, settings);
  return { name: text(data.name, "Ruleset name", 40), settings: JSON.stringify(settings) };
}

async function createGame(env: Env, host: User, data: Record<string, unknown>): Promise<string> {
  const settings = parseSettings(data.settings);
  if (typeof settings === "string") throw new HttpError(400, settings);
  if (!installedLists.includes(settings.wordList)) throw new HttpError(400, "That word list isn't installed.");
  const maxPlayers = data.maxPlayers as number;
  if (![2, 3, 4].includes(maxPlayers)) throw new HttpError(400, "Choose 2 to 4 players.");
  const password = typeof data.password === "string" ? data.password : "";
  if (password.length > 100) throw new HttpError(400, "The password can be up to 100 characters.");
  const id = [...crypto.getRandomValues(new Uint8Array(10))].map((b) => "abcdefghjkmnpqrstuvwxyz023456789"[b % 32]).join("");
  await room(env, id).create({ id, host, rulesetName: text(data.rulesetName, "Ruleset name", 40), settings, maxPlayers, password });
  return id;
}

async function lobby(env: Env, user: User) {
  const { results } = await env.DB.prepare(
    `SELECT g.*, (SELECT json_group_array(name) FROM (SELECT name FROM game_players WHERE game_id = g.id ORDER BY position)) AS players,
       EXISTS (SELECT 1 FROM game_players WHERE game_id = g.id AND user_id = ?1) AS mine
     FROM games g
     WHERE g.status = 'waiting' OR (g.status = 'playing' AND g.id IN (SELECT game_id FROM game_players WHERE user_id = ?1))
     ORDER BY g.created_at DESC LIMIT 100`,
  ).bind(user.id).all<Record<string, any>>();
  return results.map((g) => ({
    id: g.id, status: g.status, rulesetName: g.ruleset_name, settings: upgradeSettings(JSON.parse(g.settings)), maxPlayers: g.max_players,
    hasPassword: !!g.has_password, players: JSON.parse(g.players), mine: !!g.mine,
  }));
}
