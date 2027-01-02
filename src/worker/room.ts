import { DurableObject } from "cloudflare:workers";
import { FileError, readGame } from "../shared/gamefile";
import { act, advanceClock, newGame, nextClockEvent, type Action, type GameState } from "../shared/engine";
import { RuleError, type Placement } from "../shared/placement";
import { readBoard, type BestPlay, type Moment } from "../shared/replay";
import type { Settings, WordListId } from "../shared/settings";
import { viewFor, type Review, type RoomView, type ServerMessage, type SharedReplay } from "../shared/view";
import type { User } from "./auth";
import { bestPlay } from "./solver";
import { define, installedLists, isWord, lexicon, twoLetterWords } from "./words";

/** How long a room is kept with nobody connected. */
const EMPTY_MS = 30 * 60_000;
const MAX_PASSWORD_TRIES = 10;

interface Room {
  id: string;
  status: RoomView["status"];
  hostId: string;
  rulesetName: string;
  settings: Settings;
  maxPlayers: number;
  password: { salt: string; hash: string } | null;
  failedTries: Record<string, number>;
  members: User[];
  game: GameState | null;
  emptySince: number | null;
  createdAt: number;
}

export interface CreateOptions {
  id: string;
  host: User;
  rulesetName: string;
  settings: Settings;
  maxPlayers: number;
  password: string;
}
export type JoinResult = { ok: true } | { ok: false; status: number; error: string };

/** One game: its players, state, clock, and connections. Everything is saved before anyone is told about it. */
export class GameRoom extends DurableObject<Env> {
  private room: Room | null = null;
  private best: (BestPlay | null)[] | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
    ctx.blockConcurrencyWhile(async () => {
      this.room = (await ctx.storage.get<Room>("room")) ?? null;
    });
  }

  async create(o: CreateOptions): Promise<boolean> {
    if (this.room) return false;
    const now = Date.now();
    let password: Room["password"] = null;
    if (o.password) {
      const salt = crypto.randomUUID();
      password = { salt, hash: await hashPassword(o.password, salt) };
    }
    this.room = {
      id: o.id, status: "waiting", hostId: o.host.id, rulesetName: o.rulesetName, settings: o.settings,
      maxPlayers: o.maxPlayers, password, failedTries: {}, members: [o.host], game: null, emptySince: now, createdAt: now,
    };
    await this.commit();
    await this.updateLobby();
    return true;
  }

  async info(userId: string) {
    const r = this.room;
    if (!r) return null;
    return {
      status: r.status, rulesetName: r.rulesetName, settings: r.settings, maxPlayers: r.maxPlayers,
      hasPassword: !!r.password, players: r.members.map((m) => m.name), member: r.members.some((m) => m.id === userId),
    };
  }

  async join(user: User, password: string): Promise<JoinResult> {
    const fail = (status: number, error: string): JoinResult => ({ ok: false, status, error });
    const r = this.room;
    if (!r) return fail(404, "This game no longer exists.");
    if (r.members.some((m) => m.id === user.id)) return { ok: true };
    if (r.password) {
      if ((r.failedTries[user.id] ?? 0) >= MAX_PASSWORD_TRIES) return fail(429, "Too many wrong passwords for this game.");
      // Count the try before the slow hash, so parallel guesses can't slip past the limit.
      r.failedTries[user.id] = (r.failedTries[user.id] ?? 0) + 1;
      const matches = (await hashPassword(password, r.password.salt)) === r.password.hash;
      if (!matches) {
        await this.commit();
        return fail(403, "Wrong password.");
      }
      delete r.failedTries[user.id];
    }
    // Checked after hashing, since others may have joined meanwhile.
    if (this.room !== r) return fail(404, "This game no longer exists.");
    if (r.status !== "waiting") return fail(409, "This game has already started.");
    if (r.members.some((m) => m.id === user.id)) return { ok: true };
    if (r.members.length >= r.maxPlayers) return fail(409, "This game is full.");
    r.members.push(user);
    if (r.members.length === r.maxPlayers) this.start();
    await this.commit();
    await this.updateLobby();
    return { ok: true };
  }

  /** For replays: the highest-scoring play at each point of a finished game. Null if this isn't one the user played in. */
  async bestPlays(userId: string): Promise<(BestPlay | null)[] | null> {
    const r = this.room;
    if (!r?.game?.result || !r.game.history || !r.members.some((m) => m.id === userId)) return null;
    return (this.best ??= bestPlaysIn(r.game.history, r.settings.wordList));
  }

  /**
   * Reads an uploaded game, without saving anything. This isn't about a room, but finding the best plays
   * can take more CPU time than the Worker itself is allowed.
   */
  async review(file: string): Promise<{ ok: true; review: Review } | { ok: false; error: string }> {
    try {
      const { settings, date, game } = readGame(file);
      const list = settings.wordList;
      const installed = installedLists.includes(list);
      for (const entry of game.log) {
        if (entry.type !== "challenge" || !entry.definitions) continue;
        if (!installed) delete entry.definitions;
        else entry.definitions = entry.definitions.map(({ word }) => {
          const valid = isWord(list, word);
          return { word, valid, text: valid ? define(list, word) : null };
        });
      }
      return {
        ok: true,
        review: {
          settings, date, game: viewFor(game, ""),
          best: installed ? bestPlaysIn(game.history!, list) : null,
          twoLetterWords: installed ? twoLetterWords(list) : null,
        },
      };
    } catch (e) {
      if (e instanceof FileError) return { ok: false, error: e.message };
      throw e;
    }
  }

  /** WebSocket upgrade. The Worker has already authenticated the user. */
  async fetch(request: Request): Promise<Response> {
    const userId = request.headers.get("X-User-Id")!;
    const { 0: client, 1: server } = new WebSocketPair();
    if (!this.room?.members.some((m) => m.id === userId)) {
      server.accept();
      server.close(4004, "Not in this game");
      return new Response(null, { status: 101, webSocket: client });
    }
    this.ctx.acceptWebSocket(server, [userId]);
    this.room.emptySince = null;
    this.tick();
    await this.commit();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    const r = this.room;
    const userId = this.ctx.getTags(ws)[0];
    if (!r || typeof raw !== "string" || raw.length > 5000) return;
    try {
      const message = parseMessage(raw);
      if (message.type === "leave") return await this.leave(userId);
      if (message.type === "start") {
        if (userId !== r.hostId) throw new RuleError("Only the host can start the game.");
        if (r.status !== "waiting") throw new RuleError("The game has already started.");
        if (r.members.length < 2) throw new RuleError("You need at least 2 players.");
        this.start();
        await this.commit();
        return await this.updateLobby();
      }
      if (message.type !== "action") return this.updateReplay(ws, message);
      if (!r.game) throw new RuleError("The game hasn't started yet.");
      this.tick();
      const before = r.status;
      try {
        r.game = act(r.game, userId, message.action, {
          now: Date.now(), isWord: (w) => isWord(r.settings.wordList, w), define: (w) => define(r.settings.wordList, w), random,
        });
        this.tick();
      } finally {
        await this.commit();
        if (r.status !== before) await this.updateLobby();
      }
    } catch (e) {
      if (!(e instanceof RuleError)) console.error(e);
      this.send(ws, { type: "error", message: e instanceof RuleError ? e.message : "Something went wrong. Please try again." });
    }
  }

  async webSocketClose(ws: WebSocket) {
    if (!this.room) return;
    if (this.connections(ws).length === 0) this.room.emptySince ??= Date.now();
    await this.commit(ws);
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    const r = this.room;
    if (!r) return;
    // Covers a restart that dropped every connection without telling us.
    if (this.connections().length === 0) r.emptySince ??= Date.now();
    else r.emptySince = null;
    if (r.emptySince !== null && Date.now() >= r.emptySince + EMPTY_MS) return this.destroy();
    const before = r.status;
    this.tick();
    await this.commit();
    if (r.status !== before) await this.updateLobby();
  }

  private start() {
    const r = this.room!;
    r.game = newGame(r.members, r.settings, { now: Date.now(), random });
    r.status = "playing";
  }

  private async leave(userId: string) {
    const r = this.room!;
    if (r.status !== "waiting") throw new RuleError("The game has started. Resign instead.");
    r.members = r.members.filter((m) => m.id !== userId);
    for (const ws of this.ctx.getWebSockets(userId)) {
      this.send(ws, { type: "closed" });
      ws.close(4004, "Left the game");
    }
    if (r.members.length === 0) return this.destroy();
    if (r.hostId === userId) r.hostId = r.members[0].id;
    await this.commit();
    await this.updateLobby();
  }

  /**
   * The shared replay's position is kept on the connections of everyone in it. That survives the room being
   * unloaded while it's idle, and it ends by itself when the last of them leaves.
   */
  private replay(closing?: WebSocket): SharedReplay | null {
    const viewers = this.viewers(closing);
    if (!viewers.length) return null;
    return { step: viewers[0].deserializeAttachment().step, viewers: [...new Set(viewers.map((ws) => this.ctx.getTags(ws)[0]))] };
  }

  private viewers(closing?: WebSocket) {
    return this.connections(closing).filter((ws) => ws.deserializeAttachment());
  }

  private updateReplay(ws: WebSocket, message: ReplayMessage) {
    const game = this.room!.game;
    if (!game?.result || !game.history) throw new RuleError("There's no replay for this game.");
    if (message.type === "replay-leave") ws.serializeAttachment(null);
    else {
      const current = this.replay();
      if (message.type === "replay-go" && !ws.deserializeAttachment()) throw new RuleError("You're not in the shared replay.");
      // Joining goes to where the others are. With nobody there, it starts from the position asked for.
      const step = message.type === "replay-join" && current ? current.step : Math.max(0, Math.min(game.history.length - 1, message.step));
      for (const viewer of new Set([ws, ...this.viewers()])) viewer.serializeAttachment({ step });
    }
    const replay = this.replay();
    for (const to of this.connections()) this.send(to, { type: "replay", replay, ack: to === ws && "n" in message ? message.n : undefined });
  }

  private tick() {
    const r = this.room!;
    if (r.game && !r.game.result) r.game = advanceClock(r.game, Date.now());
    if (r.game?.result) r.status = "over";
  }

  /** Saves, schedules the next wake-up, then tells everyone. */
  private async commit(closing?: WebSocket) {
    const r = this.room!;
    await this.ctx.storage.put("room", r);
    const clock = (r.game && nextClockEvent(r.game)) ?? Infinity;
    await this.ctx.storage.setAlarm(Math.min(clock, (r.emptySince ?? Date.now()) + EMPTY_MS));
    for (const ws of this.connections(closing)) this.send(ws, { type: "room", room: this.view(this.ctx.getTags(ws)[0], closing) });
  }

  private view(userId: string, closing?: WebSocket): RoomView {
    const r = this.room!;
    const online = new Set(this.connections(closing).map((ws) => this.ctx.getTags(ws)[0]));
    return {
      id: r.id, status: r.status, hostId: r.hostId, rulesetName: r.rulesetName, settings: r.settings,
      maxPlayers: r.maxPlayers, hasPassword: !!r.password,
      members: r.members.map((m) => ({ ...m, online: online.has(m.id) })),
      twoLetterWords: r.settings.showTwoLetterWords || r.status === "over" ? twoLetterWords(r.settings.wordList) : null,
      game: r.game && viewFor(r.game, userId),
      replay: this.replay(closing),
      createdAt: r.createdAt,
      serverNow: Date.now(),
    };
  }

  private connections(except?: WebSocket) {
    return this.ctx.getWebSockets().filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN);
  }

  private send(ws: WebSocket, message: ServerMessage) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // The connection just dropped. The player gets the full state when they reconnect.
    }
  }

  private async updateLobby() {
    const r = this.room;
    if (!r) return;
    const { DB } = this.env;
    try {
      await DB.batch([
        DB.prepare(
          `INSERT INTO games (id, status, ruleset_name, settings, max_players, has_password, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET status = excluded.status`,
        ).bind(r.id, r.status, r.rulesetName, JSON.stringify(r.settings), r.maxPlayers, r.password ? 1 : 0, r.createdAt),
        DB.prepare("DELETE FROM game_players WHERE game_id = ?").bind(r.id),
        ...r.members.map((m, i) =>
          DB.prepare("INSERT INTO game_players (game_id, user_id, name, position) VALUES (?, ?, ?, ?)").bind(r.id, m.id, m.name, i)),
      ]);
    } catch (e) {
      console.error("Lobby update failed", e); // The game itself is unaffected.
    }
  }

  private async destroy() {
    const id = this.room!.id;
    // Lobby first: if this fails, the alarm retries while the room still exists.
    await this.env.DB.batch([
      this.env.DB.prepare("DELETE FROM games WHERE id = ?").bind(id),
      this.env.DB.prepare("DELETE FROM game_players WHERE game_id = ?").bind(id),
    ]);
    this.room = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}

/** `n` numbers a player's messages, so they can tell which ones the server has handled. */
type ReplayMessage = { type: "replay-join" | "replay-go"; step: number; n: number } | { type: "replay-leave" };
type ClientMessage = { type: "start" } | { type: "leave" } | { type: "action"; action: Action } | ReplayMessage;

/** Browsers can send anything, so check the shape before the engine sees it. */
function parseMessage(raw: string): ClientMessage {
  const bad = new RuleError("Invalid message.");
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    throw bad;
  }
  if (m?.type === "start" || m?.type === "leave" || m?.type === "replay-leave") return { type: m.type };
  if (m?.type === "replay-join" || m?.type === "replay-go") {
    if (!Number.isInteger(m.step) || !Number.isInteger(m.n)) throw bad;
    return { type: m.type, step: m.step, n: m.n };
  }
  const a = m?.type === "action" ? m.action : null;
  switch (a?.type) {
    case "pass": case "challenge": case "accept": case "resign": case "extend":
      return { type: "action", action: { type: a.type } };
    case "exchange":
      if (!Array.isArray(a.tiles) || !a.tiles.every((t: unknown) => typeof t === "string")) throw bad;
      return { type: "action", action: { type: "exchange", tiles: a.tiles } };
    case "play": {
      if (!Array.isArray(a.placements)) throw bad;
      const placements = a.placements.map((p: any): Placement => {
        if (typeof p?.cell !== "number" || typeof p.letter !== "string" || typeof p.blank !== "boolean") throw bad;
        return { cell: p.cell, letter: p.letter, blank: p.blank };
      });
      return { type: "action", action: { type: "play", placements } };
    }
  }
  throw bad;
}

const bestPlaysIn = (history: Moment[], list: WordListId) =>
  history.map((m): BestPlay | null => {
    const play = m.turn === null ? null : bestPlay(readBoard(m.board), [...m.racks[m.turn]], lexicon(list));
    return play && { ...play, definitions: [...new Set(play.words)].map((word) => ({ word, valid: true, text: define(list, word) })) };
  });

const random = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

async function hashPassword(password: string, salt: string): Promise<string> {
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", text.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: text.encode(salt), iterations: 100_000 }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}
