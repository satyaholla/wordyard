import { useLayoutEffect, useRef, type RefObject } from "react";

interface Box { x: number; y: number; w: number; h: number }
/** Where a tile belongs, measured from the corner of the rack or board so that scrolling doesn't matter. */
interface Seen extends Box { home: string; homeWidth: number; el: HTMLElement; motion: Animation | null }

const EASE = "cubic-bezier(.2, .8, .3, 1)";
const box = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};

/**
 * After each render, slides every [data-tile] from where it was showing to where it now belongs.
 * A tile that's still moving carries on from wherever it is. `released` is a tile that was just let go, and where.
 */
export function useTileMotion(table: RefObject<HTMLElement | null>, released: RefObject<{ tile: number; at: Box } | null>) {
  const seen = useRef(new Map<number, Seen>());
  useLayoutEffect(() => {
    const before = seen.current;
    const after = new Map<number, Seen>();
    const dropped = released.current;
    released.current = null;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const homes = new Map<string, Box>();
    for (const home of ["board", "rack"]) {
      const el = table.current?.querySelector(`.${home}`);
      if (el) homes.set(home, box(el));
    }

    for (const el of table.current?.querySelectorAll<HTMLElement>("[data-tile]") ?? []) {
      const id = Number(el.dataset.tile);
      const home = el.closest(".rack") ? "rack" : "board";
      const base = homes.get(home)!;
      const old = before.get(id);

      // Measure with and without any motion in progress.
      const running = old?.el === el && old.motion?.playState === "running" ? old.motion : null;
      const time = running?.currentTime ?? null;
      const showing = box(el);
      running?.cancel();
      const to = box(el);
      const now: Seen = { x: to.x - base.x, y: to.y - base.y, w: to.w, h: to.h, home, homeWidth: base.w, el, motion: null };
      after.set(id, now);
      if (reduce) continue;

      const oldBase = old && homes.get(old.home);
      let from: Box | null = null;
      if (dropped?.tile === id) from = dropped.at;
      else if (old && oldBase && oldBase.w === old.homeWidth) {
        const same = old.home === home && Math.abs(old.x - now.x) < 0.5 && Math.abs(old.y - now.y) < 0.5;
        if (same) {
          if (running) { running.play(); running.currentTime = time; now.motion = running; }
          continue;
        }
        from = {
          x: oldBase.x + old.x + showing.x - to.x, y: oldBase.y + old.y + showing.y - to.y,
          w: old.w * (showing.w / to.w), h: old.h * (showing.h / to.h),
        };
      } else if (!old && before.size) {
        el.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: EASE });
      }
      if (!from) continue;

      const above = dropped?.tile === id || old?.home !== home;
      const start = `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.w / to.w}, ${from.h / to.h})`;
      const layer = above ? { zIndex: 5 } : {};
      now.motion = el.animate(
        [{ transform: start, transformOrigin: "0 0", ...layer }, { transform: "translate(0px, 0px) scale(1, 1)", transformOrigin: "0 0", ...layer }],
        // Added to the tile's own transform, which is what makes room for a dragged tile.
        { duration: dropped?.tile === id ? 150 : 180, easing: EASE, composite: "add" },
      );
    }
    seen.current = after;
  });
}
