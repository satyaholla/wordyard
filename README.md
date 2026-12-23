# Wordyard

A word game to play with friends in the browser, with a lobby, custom rulesets, clocks, and challenges. The rules are in [RULES.md](RULES.md).

**This is a vibecoded game.** The code was written by AI (Claude Code), directed by a human. It's a non-commercial hobby project.

## Running it

    npm ci
    npm run dev        # http://localhost:8787, sign in with any name
    npm test
    npm run typecheck

To try a game alone, sign in with a different name in a private window.

## Word lists

Put `nwl.txt` or `collins.txt` in `wordlists/` (one word per line; anything after the word is ignored), then restart.
Git ignores that folder because those lists are proprietary. The public-domain ENABLE list is downloaded the first time you run the app.

## Layout

- `src/shared`: rules engine, scoring, and settings, used by both the server and the browser
- `src/worker`: API (`index.ts`), sessions (`auth.ts`), and one Durable Object per game (`room.ts`)
- `src/client`: React app
