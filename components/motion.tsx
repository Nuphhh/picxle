"use client";

// Small motion pieces for the game screen. The keyframes they use live in
// app/globals.css under "Game moments".
//
// Every piece here is decoration only: absolutely positioned (so nothing else
// on the page moves), pointer-events: none (so taps go straight through) and
// drawn in theme colours (so it works in light and dark).
import { useEffect, useState, type CSSProperties } from "react";
import { useReducedMotion } from "@/components/useReducedMotion";

// Where each burst square flies. Worked out once, not on every render, and
// not random: a fixed spread (an even circle, nudged a little per square) looks
// just as lively and means every win looks the same, which is easy to test.
const BURST_COLOURS = ["var(--accent)", "var(--green)", "var(--heart)"];
export const BURST_BITS = Array.from({ length: 14 }, (_, i) => {
  const wobble = ((i * 37) % 11) / 11;            // 0..1, a fixed per-square nudge
  const angle = (i / 14) * Math.PI * 2 + wobble * 0.4;
  const distance = 110 + Math.round(wobble * 70);  // 110–180px
  return {
    dx: Math.round(Math.cos(angle) * distance),
    dy: Math.round(Math.sin(angle) * distance),
    size: 6 + (i % 3) * 2,                         // 6, 8 or 10px
    colour: BURST_COLOURS[i % 3],
  };
});

/** The win burst: 14 square "pixels" fly out from the middle of the picture
 *  and fade over 600ms. The parent removes it afterwards. */
export function PixelBurst() {
  return (
    <div aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "visible", zIndex: 2 }}>
      {BURST_BITS.map((b, i) => (
        <span key={i} className="px-burst-bit" style={{
          width: b.size, height: b.size, marginLeft: -b.size / 2, marginTop: -b.size / 2,
          background: b.colour,
          // The keyframe reads these to know where this square is going.
          "--dx": `${b.dx}px`, "--dy": `${b.dy}px`,
        } as CSSProperties} />
      ))}
    </div>
  );
}

// The heart's four quarters: where each one starts (as a fraction of the heart)
// and which way it falls.
const SHARDS = [
  { x: 0, y: 0, dx: -7, dy: 14 },
  { x: 0.5, y: 0, dx: 6, dy: 16 },
  { x: 0, y: 0.5, dx: -4, dy: 20 },
  { x: 0.5, y: 0.5, dx: 8, dy: 22 },
];

/** A heart breaking: four square pixels of heart colour drop and fade over
 *  400ms, on top of the (now empty) heart. Removes itself when done. */
export function HeartShards({ size }: { size: number }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDone(true), 450);
    return () => clearTimeout(t);
  }, []);
  if (done) return null;
  const piece = Math.round(size / 2.6);
  return (
    <span aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
      {SHARDS.map((s, i) => (
        <span key={i} className="px-shard" style={{
          left: s.x * size + (size / 2 - piece) / 2, top: s.y * size * (6 / 7),
          width: piece, height: piece, background: "var(--heart)",
          "--dx": `${s.dx}px`, "--dy": `${s.dy}px`,
        } as CSSProperties} />
      ))}
    </span>
  );
}

/**
 * Count a number up from `from` to `target` over `ms`, in whole numbers.
 * Pass `from: null` (or a reduced-motion player) and it just shows `target`.
 * Only ever counts UP: if the number went down (a streak that broke), there's
 * nothing to celebrate, so it shows the new value straight away.
 *
 * It's a hook because it has to re-render the component on each new number.
 */
export function useCountUp(target: number, from: number | null, ms = 600): number {
  const reduced = useReducedMotion();
  const run = from !== null && from < target && !reduced && typeof requestAnimationFrame === "function";
  const [shown, setShown] = useState<number | null>(null);

  useEffect(() => {
    if (!run || from === null) return;
    let id = 0;
    let start: number | null = null;
    const tick = (now: number) => {
      start ??= now;
      const t = Math.min(1, (now - start) / ms);
      // floor: the number only reaches `target` right at the end, so even a
      // +1 streak visibly ticks over rather than already being there.
      setShown(from + Math.floor((target - from) * t));
      if (t < 1) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(id); setShown(null); };
  }, [run, from, target, ms]);

  if (!run) return target;
  return shown ?? from;
}
