import type { Settings, WordListId } from "../shared/settings";

/** Also set in index.html. */
export const APP_NAME = "Wordyard";

export interface Me { user: { id: string; name: string } | null; devLogin: boolean; wordLists: WordListId[] }
export interface Ruleset { id: string; name: string; settings: Settings }
export interface GameSummary {
  status: "waiting" | "playing" | "over";
  rulesetName: string;
  settings: Settings;
  maxPlayers: number;
  hasPassword: boolean;
  players: string[];
}
export interface LobbyGame extends GameSummary { id: string; mine: boolean }
export interface GameInfo extends GameSummary { member: boolean }

export async function api<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  }).catch(() => {
    throw new Error("Can't reach the server. Check your connection.");
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error ?? "Something went wrong. Please try again.");
  return data;
}
