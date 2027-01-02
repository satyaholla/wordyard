# Game rules plan

Items marked **(proposed)** are defaults that have not been explicitly confirmed. They are collected under [To confirm](#to-confirm).

## 1. Hosting and rulesets

For each game, the host picks a **ruleset**, the number of players (2-4), and an optional password.

### What a ruleset contains

| Setting | Options | Default |
|---|---|---|
| Word list | NWL (North America) or Collins (international) | NWL **(proposed)** |
| Clock type | Total time, per-move, or both | Total time |
| Total time | Minutes per player for the whole game | 25 **(proposed)** |
| Overtime | Immediate loss, or points per minute with a cap | Points **(proposed)** |
| Overtime points | Points lost per minute or part of a minute | 10 **(proposed)** |
| Overtime cap | Minutes over before forfeiting | 10 **(proposed)** |
| Per-move time | Seconds per turn | 120 **(proposed)** |
| Extension length | Seconds added per extension | 60 **(proposed)** |
| Challenge mode | Double challenge, point penalty, no challenges | Double challenge |
| Penalty points (N) | Whole number, 0-50; point penalty mode only | 5 |
| Show definitions after a challenge | On / off; not used with no challenges | Off |
| Allow exchanges with fewer than 7 tiles in the bag | On / off | Off |
| Show 2-letter words | On / off | Off **(proposed)** |
| Show opponent's tiles once the bag is empty (2 players) | On / off | Off **(proposed)** |

### Saved rulesets

- Players can create, name, edit, duplicate, and delete rulesets. They are saved to the player's account.
- When hosting, a player picks a saved ruleset or a built-in one, and can adjust it for that game only.
- Built-in rulesets **(proposed)**:
  - **Tournament:** the defaults above.
  - **Casual:** same clock, no challenges, 2-letter words shown, opponent's tiles shown once the bag is empty.
  - **Quick:** 60-second per-move clock only, no challenges.
- The lobby shows each game's ruleset name and full settings. Anyone can save a copy to their own account. **(proposed)**
- A game keeps its own copy of the settings, so editing a ruleset never affects existing games.
- Passwords are never part of a ruleset. The lobby shows only whether a game has one.

## 2. Setup

- The board is exactly the tournament layout: 15x15, with the standard bonus squares.
- There are 100 tiles, including 2 blanks, with the standard letter counts and values. **(proposed)**
- Each player starts with 7 tiles. Turn order is random. **(proposed)**
- Words are checked against the tournament word list chosen in the ruleset: NWL or Collins.
- These lists are proprietary, so each one is a private server file that we supply. The full lists are never sent to browsers. The host can only pick lists that are installed. ENABLE, which is public domain, stands in during development.

## 3. Taking a turn

On their turn, a player does one of the following:

- **Play** tiles on the board, then immediately draw back up to 7, or as many as the bag has left.
- **Exchange** one or more tiles, scoring zero. This requires at least 7 tiles in the bag. **(proposed)** If the ruleset allows it, a player can also exchange with fewer in the bag, but no more tiles than the bag has left.
- **Pass**, scoring zero.

A player can also **resign**. See section 9.

### Placement

The server always rejects an illegal placement, in every challenge mode, and the player can try again:

- All tiles go in one row or one column, with no gaps once existing tiles are counted.
- The first play covers the center square and uses at least 2 tiles.
- Every later play connects to a tile already on the board.

### Scoring

- Every new word formed is scored, including cross-words.
- Letter bonuses apply before word bonuses. Bonus squares count only on the turn they are covered.
- Blanks score zero. Their letter is fixed when played, and becomes blank again if the play is undone.
- Playing all 7 tiles earns 50 extra points.

## 4. Invalid words and challenges

| | Double challenge | Point penalty | No challenges |
|---|---|---|---|
| Invalid word played | Stands unless challenged | Stands unless challenged | Rejected; player tries again |
| Successful challenge | Play is undone | Play is undone | - |
| Failed challenge | Challenger loses their turn | Challenger loses N points and still takes their turn | - |
| Final play | Checked automatically | Accept / Challenge prompt | Rejected if invalid |

### Who can challenge, and when

- Only the next player can challenge.
- They can do so until they make their own move (play, exchange, or pass) or their turn times out. Their clock runs while they decide.
- A challenge covers the whole play. It succeeds if any word formed is invalid. The result does not say which word was invalid, unless the ruleset shows definitions.
- Each play can be challenged only once.

### Definitions

If the ruleset allows it, every challenge, successful or not, shows all players a brief definition of each word in the play. Invalid words are marked as not in the word list instead, so this also reveals which words were invalid.

- Definitions come from the word list's own file if it has them, then from Wiktionary, then from Collins if it's installed. ENABLE's file has none, so its definitions come from the other two.
- A few valid words have no definition available, and the game says so.
- They stay in the list of moves for the rest of the game.
- A final play that is checked automatically is not a challenge, so it shows no definitions.

### Successful challenge

1. The played tiles return to the player's rack.
2. The tiles drawn after the play go back into the bag, which is reshuffled.
3. The play's score is removed.
4. The player's turn is over, and the challenger takes their turn.

The player has already seen the tiles they drew. This small information leak is accepted. Other players never see them.

### Failed challenge

- The play stands, and the player keeps their score and new tiles.
- **Double challenge:** the challenger's turn is skipped. With 2 players, the opponent plays again. With 3-4, play moves to the player after the challenger.
- **Point penalty:** N points come off the challenger's score, however many words were formed. Scores can go below zero.

## 5. Final play

A final play uses a player's last tile when the bag is empty.

- **Double challenge:** the server checks it automatically.
  - Valid: the game ends.
  - Invalid: handled as a successful challenge. The tiles return, the play scores zero, the turn is over, and the game continues.
- **Point penalty:** the next player must choose **Accept** or **Challenge**, with their clock running.
  - Accept: the game ends.
  - Failed challenge: the challenger loses N points, then the game ends.
  - Successful challenge: the play is undone and the game continues with the challenger's turn.
  - If the next player's per-move clock runs out, or they forfeit, before choosing, the play is accepted and the game ends.
- **No challenges:** an invalid play is rejected and the player tries again. A valid one ends the game.

## 6. Clocks

A ruleset uses a total clock, a per-move clock, or both. At least one is required, so nobody can stall forever. **(proposed)**

### Total clock

- Each player has one time budget for the whole game. Only the current player's clock runs.
- When it runs out, the ruleset decides what happens:
  - **Immediate loss:** the player forfeits.
  - **Points:** they lose the set number of points for each minute, or part of one, over. This is applied at the end of the game. They forfeit on reaching the cap.

### Per-move clock

- It restarts at the beginning of every turn.
- Any opponent can extend the current player's clock, as many times as they like.
- If it runs out, the player can't move, and their opponents see a 10-second countdown. An opponent who extends the clock before the countdown ends gives the player the full extension from that moment.
- If nobody does, the player loses their turn. Tiles they placed but did not submit return to their rack.
- An extension does not add to the total clock. The total clock is paused during the countdown, but not otherwise. **(proposed)**

## 7. Disconnection

- The current player's clocks keep running if they disconnect. **(proposed)**
- A returning player gets the full current game state, including their rack, clocks, and any open challenge window.
- If every player disconnects, the game is kept for 30 minutes, then deleted. Clocks keep running during that time. **(proposed)**

## 8. Information during the game

- Every player can open a read-only rules panel at any time. It shows this game's settings and explains the rules that apply.
- If the ruleset allows it, players can also open the full list of valid 2-letter words, taken from the word list in use. In a replay, they always can.
- Every player can open the bag panel. It shows how many tiles are left in the bag, and how many of each letter are not on the board or in their own hand.
- In a 2-player game, once the bag is empty, the opponent's tiles can be worked out from what is visible. If the ruleset allows it, they are shown in the opponent's bubble.
- Clocks keep running while any panel is open. **(proposed)**

## 9. Ending the game

The game ends when:

- a final play is accepted or found valid;
- there are 3 scoreless turns in a row per remaining player, so 6 in a two-player game **(proposed)**; or
- only one player remains after resignations and forfeits.

A scoreless turn is a pass, an exchange, an undone play, or a turn lost to a failed challenge or the per-move clock. **(proposed)**

### Final scoring (proposed)

- **After a final play, 2 players:** the player who went out gains double the value of the opponent's remaining tiles.
- **After a final play, 3-4 players:** each other player loses the value of their own remaining tiles, and the player who went out gains the total.
- **After too many scoreless turns:** each player loses the value of their own remaining tiles.
- Overtime penalties are then subtracted. The highest score wins, and ties are shared.

### Resigning and forfeiting (proposed)

- With 2 players, the other player wins regardless of score.
- With 3-4 players, the rest play on. The player who left ranks last, and their tiles are set aside, not returned to the bag.
- If the player who left could have challenged the previous play, that play is accepted.

## 10. Replays

Once a game is over, its replay opens for its players by itself. Closing it shows the results, where they can open it again. There is no setting for this.

- It opens at the final position, with the result. They can step through every move from there. Each position shows the board, scores, clocks, and every player's tiles.
- **Show best play** is off at first, so there's time to think. While it's on, each position also shows the highest-scoring valid play for the player whose turn it is, in its own color on the board, with its points and the definition of every word it makes. Their tiles stay in the rack below. It also shows what they really did next. It can be turned on at the final position too, where there's no play to show until they step back.
- That play is only the one worth the most points, not necessarily the wisest. If several are worth the same, one of them is shown.
- Nothing is suggested when a player can only accept or challenge a final play.
- **Shared view** is off at first, so each player moves through the replay by themselves. While it's on, everyone who has it on sees the same position, and any of them can move it. Turning it on goes to where the others are, or shares the player's own position if nobody else is there. Turning it off stays at the current position. **Show best play** is always each player's own choice.
- Tiles and suggested plays are never sent to anyone until the game is over.
- A replay lasts as long as its game does. See section 7. To keep a game, a player can download it as a small text file.
- Anyone signed in can upload one of these files from the lobby to replay it. Uploaded games aren't saved. [NOTATION.md](NOTATION.md) describes the format.

## To confirm

1. **Word lists:** NWL as the default, and where the NWL and Collins files come from.
2. **Ruleset defaults:** the default values, the built-in rulesets, and copying rulesets from the lobby.
3. **Clocks:** at least one is required, and extensions do not affect the total clock.
4. **Disconnection:** clocks keep running, and empty games are kept for 30 minutes.
5. **Scoreless turns:** the limit, and what counts toward it.
6. **3-4 players:** final scoring, and what happens when someone leaves.
7. **Standard details:** tile set, random turn order, and the 7-tile minimum for exchanges.
