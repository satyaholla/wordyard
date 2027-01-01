# Wordyard

A word game to play with friends in the browser, with a lobby, custom rulesets, clocks, and challenges. The rules are in [RULES.md](RULES.md), and the format of downloaded games is in [NOTATION.md](NOTATION.md).

**This is a vibecoded game.** The code was written by AI (Claude Code), directed by a human. It's a non-commercial hobby project.

## Running it

    npm ci
    npm run dev        # http://localhost:8787, sign in with any name
    npm test
    npm run typecheck

To try a game alone, sign in with a different name in a private window.

## Word lists

Put `nwl.txt` or `collins.txt` in `wordlists/` (one word per line, optionally followed by its definition), then restart.
Git ignores that folder because those lists are proprietary. The public-domain ENABLE list is downloaded the first time you run the app.

### Definitions

Games can show definitions after a challenge. They come from the NWL or Collins file if it has them, and otherwise from `data/enable-definitions.txt.gz`, which covers 98.6% of ENABLE.
That file is shortened from [Wiktionary](https://en.wiktionary.org), using the [kaikki.org](https://kaikki.org) export of October 30, 2026. It's available under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
If neither has a word, its definition comes from the Collins file, if that's installed.
You don't normally need to rebuild it. `npm run definitions` does that, and downloads about 3.4 GB.

## Layout

- `src/shared`: rules engine, scoring, and settings, used by both the server and the browser
- `src/worker`: API (`index.ts`), sessions (`auth.ts`), and one Durable Object per game (`room.ts`)
- `src/client`: React app
