import { RACK_SIZE } from "../shared/board";

/** Must match .rack in styles.css. */
export const TILE_HEIGHT = 50;
const MAX_TILE_WIDTH = 50;
const GAP = 5;

/** Tiles stay this wide however many are in the rack, so slots are always the same distance apart. */
export const tileWidth = (rackWidth: number) =>
  Math.min(MAX_TILE_WIDTH, (rackWidth - GAP * (RACK_SIZE - 1)) / RACK_SIZE);
export const slotPitch = (rackWidth: number) => tileWidth(rackWidth) + GAP;

/** Which of `count` centered slots is nearest to a point `offset` pixels right of the rack's center. */
export const slotAt = (offset: number, count: number, pitch: number) =>
  Math.max(0, Math.min(count - 1, Math.round(offset / pitch + (count - 1) / 2)));

/**
 * How many slots each rack tile moves aside during a drag. `slot` is where the gap opens, or null for no gap.
 * The dragged tile may be in the rack already or come from the board.
 */
export function shifts(rack: number[], dragged: number, slot: number | null): Map<number, number> {
  const others = rack.filter((id) => id !== dragged);
  const count = others.length + (slot === null ? 0 : 1);
  return new Map(others.map((id, i) => {
    const to = slot !== null && i >= slot ? i + 1 : i;
    return [id, to - (count - 1) / 2 - (rack.indexOf(id) - (rack.length - 1) / 2)];
  }));
}

/** Moves a tile to a slot among the tiles showing in the rack. `all` also includes tiles placed on the board. */
export function moveToSlot<T extends { id: number }>(all: T[], id: number, slot: number, showing: (tile: T) => boolean): T[] {
  const moved = all.find((t) => t.id === id);
  if (!moved) return all;
  const rest = all.filter((t) => t !== moved);
  const next = rest.filter(showing)[slot];
  rest.splice(next ? rest.indexOf(next) : rest.length, 0, moved);
  return rest;
}
