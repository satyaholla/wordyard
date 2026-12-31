# Plan: natural tile movement and a clearer score

**Status:** A and B are built and tested in Chrome with a mouse and simulated touch. Not yet tried on a real phone. Step 5 below is what's left.

Don't edit `src/` during a game. The running server watches those files, so each save rebuilds the game and briefly disconnects everyone.

## A. Make the rack tiles move naturally

### What's wrong now

- Nothing moves until you let go. The order only changes in `drop()` (`src/client/Game.tsx`), and then the tiles jump to their new places.
- The tile you pick up jumps so that it's centered just above the pointer, wherever you grabbed it.
- A faded copy stays behind in the rack, so there's never a real gap.
- When you let go, the tile disappears and reappears instead of landing.
- Each pointer movement redraws the whole game screen, including all 225 squares, which may make dragging less smooth.

### How it should feel

1. **Pick up:** the tile lifts slightly (a little larger, with a shadow) and stays under the pointer at the spot you grabbed. On touch screens it also rises a little, so your finger doesn't hide it.
2. **Drag along the rack:** once the tile is halfway over its neighbor, the neighbor slides into the space it left. This works in both directions and across several tiles, and reverses smoothly if you change your mind.
3. **Drag to the board:** the gap in the rack closes, and the square you'd land on is highlighted.
4. **Drag back to the rack:** a gap opens where the tile would go. This includes tiles already placed on the board.
5. **Let go:** the tile glides into its slot or square. If it can't go there, it glides back to where it came from.
6. **Shuffle, Recall, and new tiles:** the rack tiles slide to their new places instead of jumping.

Slides take about 180 ms and landing about 150 ms. We can tune both by feel.

### How to build it

No new libraries are needed.

- **New file `src/client/rack.ts`:** small functions with no screen code, so they can be tested directly.
  - Work out which slot a tile is over, from its center.
  - Work out how far each other tile should shift.
  - Work out the new order after a drop. `tiles` also contains tiles that are on the board, so insert next to a neighboring tile's ID, not at a visible position number.
- **Fixed slot size:** make rack tiles the same size however many there are (small enough for 7 on a phone). The slot positions then stay predictable.
- **During a drag:** shift the other tiles with CSS `transform` and a transition. Don't reorder or remove the page elements until the drop, because removing the touched element can cut off a drag on phones.
- **Slot detection:** use positions measured when the drag starts, not the moving tiles' current positions. Otherwise tiles can flicker back and forth.
- **Floating tile:** move it directly through a ref. Update React state only when the slot or square underneath changes.
- **On drop:** save the new order, then animate each tile from where it appeared to where it now belongs. Shuffle, Recall, and new tiles use the same code.
- **Drop target:** use the center of the floating tile, so it lands where it looks like it will.

### Cases to handle

- A quick tap still selects a tile, and tapping a placed tile still returns it (keep the 6-pixel threshold).
- Typing words and using the keyboard still work, and Tab follows the visible order.
- A blank still asks for its letter. It waits where it was until you choose.
- If the turn ends or the rack changes mid-drag, the drag ends cleanly.
- If the phone interrupts the drag, the tile glides back.
- If the device is set to reduce motion, tiles move without animation.

## B. Make a play's score more obvious

### What's wrong now

The score is an ordinary line of text under the board ("This play scores 24."). It looks the same as every other message there, and it's away from the tiles you're looking at.

### Options

| | Idea | For | Against |
|---|---|---|---|
| 1 | **Badge on the board:** a bold number on the corner of the last tile you placed | Right where you're looking, updates with each tile | Covers part of a nearby square |
| 2 | **Score on the button:** "Play for 24" | Always in the same place, seen just before you commit | Away from the board |
| 3 | **Breakdown under the board:** "QUIZ 48 + ZA 22 = 70" | Shows why a play scores what it does | More to read, needs a change to the shared scoring code |
| 4 | **New total on the scoreboard:** "132 → 156" | Shows how the play affects the game | Far from the tiles, easy to miss |

**Suggestion:** 1 and 2 together. Add 3 if you want to see where the points come from.

**Built:** 1 and 2. The line of text is now only for screen readers.

**Badge placement** (`src/client/badge.ts`): small, on the top right corner of the top letter of a down word or the last letter of an across word. If another tile is next to that corner, it moves just off it, into the square above a down word or after an across word, which is always empty. At the right edge it goes above the last letter, or below if there's a tile above.

### Rules for any option

- Show a score only when the placement is allowed. Otherwise keep the current explanation, such as "Tiles can't have gaps between them."
- Don't suggest the word is valid. The score is worked out without checking the word list, so avoid check marks and green.
- Still show the score when planning a move on someone else's turn.
- The badge must not block clicks or drags, must stay inside the board at the edges, and must differ from the small letter values on tiles.
- Screen readers should still hear the score.

### How to build it

- **Options 1 and 2:** `preview` in `Game.tsx` already has the score, so only `Game.tsx` and `styles.css` change.
- **Option 3:** `evaluate()` in `src/shared/placement.ts` also needs to return each word's score and the 50-point bonus. The server uses this function too, so add tests.
- **Option 4:** change `Scoreboard` in `Game.tsx`.

## Order of work

1. Wait until the current game is over.
2. Build A, then B.
3. Add tests for `rack.ts`, then run `npm test` and `npm run typecheck`.
4. Try it in a real browser in a separate test game, with a mouse and with simulated touch: reorder both ways, rack to board, board to rack, a drop in a bad spot, a blank, and a turn ending mid-drag.
5. You try it on your laptop and phone, and we adjust the speeds.

Everyone needs to refresh the page to get the new version.

## Also fixed

While choosing tiles to exchange, you could still drag a tile onto the board. Now you can't.
