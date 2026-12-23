CREATE TABLE users (
  id TEXT PRIMARY KEY,
  subject TEXT NOT NULL UNIQUE, -- login provider + its user id, e.g. "dev:sam"
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE rulesets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  settings TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX rulesets_by_user ON rulesets(user_id);
-- Lobby index only. Each GameRoom object owns its real state.
CREATE TABLE games (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  ruleset_name TEXT NOT NULL,
  settings TEXT NOT NULL,
  max_players INTEGER NOT NULL,
  has_password INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX games_by_status ON games(status, created_at);
CREATE TABLE game_players (
  game_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  position INTEGER NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
CREATE INDEX game_players_by_user ON game_players(user_id);
