# Game files

A finished game can be downloaded from its results and uploaded from the lobby to replay it. The file is plain text, usually about 1 KB. The code is in `src/shared/gamefile.ts`.

    Wordyard game, version 1
    Date: 2026-12-30
    Dictionary: ENABLE
    Challenges: double
    Clock: 25 min, 10 points per min over, max 10 min over
    Options: definitions, low-bag exchanges
    Player 1: Ann, CATXVV?
    Player 2: Bob, SOEEIIU

    1 8H CAT +10, drew AAB @0:12
    2 K8 SO +8, drew NN @0:30
    1 challenge failed @0:20
    2 exchange EE, drew RT @0:41
    1 pass @0:25
    2 resign

    Final scores: 10, 8

## Heading

| Line | Values |
|---|---|
| Dictionary | `NWL`, `Collins`, or `ENABLE` |
| Challenges | `double`, `none`, or the penalty, such as `5 points` |
| Clock | `25 min` for the whole game, `120 sec per move`, or both, separated by a comma. Without `points per min over`, running out loses the game. |
| Options | `definitions` and `low-bag exchanges`, if the ruleset had them. Left out if it had neither. |
| Player | Name and starting tiles, in turn order. `?` is a blank. |

## Moves

Each line starts with the player's number.

| Move | Meaning |
|---|---|
| `8H CAT +10, drew AAB` | Played CAT for 10 points, then drew A, A, and B |
| `8H CTA invalid` | A final play that was checked automatically and rejected (double challenge only) |
| `exchange EE, drew RT` | Put back E and E, and drew R and T |
| `challenge won` | Challenged the previous play, which was invalid and undone |
| `challenge failed` | Challenged the previous play, which was valid |
| `accept` | Accepted a final play |
| `pass` | Passed |
| `timeout` | Ran out of time for the move |
| `resign`, `forfeit` | Left the game, by choice or by running out of time |

- **Squares:** rows are 1 to 15 from the top, and columns are A to O from the left. The row comes first for a word going across (`8H`), and the column for one going down (`H8`).
- **Letters:** lowercase is a blank. Letters in brackets were already on the board, as in `8D Z(OE)A`. Only the main word is written, not the words crossing it.
- **Clock:** `@0:12` is the total time used so far by the player whose turn it was, rounded up to the second. It's left out if it hasn't changed.

## Reading a file

Moves are played through the real rules, so everything else is worked out: positions, crossing words, penalties, and the result. A file with an impossible move or a wrong score is rejected, with the line number.

Whether a challenged play was valid comes from the file, because dictionaries change. Best plays and definitions come from the site's copy of the dictionary. If it isn't installed, the game can still be replayed without them.
