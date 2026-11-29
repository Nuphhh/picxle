// Small shared pieces of the "Cabinet" arcade look, used by both the game
// screen (components/PicxleGame.tsx) and the home page (app/page.tsx).
//
// Everything here is purely visual: no game logic, no data fetching.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ThemeMode } from "@/src/adapters/browser/theme";
import { drawPixelated, prepareMaster } from "@/src/adapters/browser/pixelate";
import { HeartShards } from "@/components/motion";
import { seasonFor, twelveDaysOfChristmas } from "@/src/domain/season";

// ── Pixel art from text ─────────────────────────────────────────────────────
// Each string is one row of the picture; "#" is a filled pixel, anything else
// is empty. Drawing icons this way means you can SEE the icon in the code and
// tweak it by editing characters, with no image files to manage.
//
// shapeRendering="crispEdges" tells the browser not to anti-alias (blur) the
// edges of the squares, so the pixels stay hard even when scaled up.
export function PixelArt({ rows, size, color = "currentColor", style }: {
  rows: string[];
  size: number;          // rendered width in CSS px (height follows the grid)
  color?: string;
  style?: CSSProperties;
}) {
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  // One path made of 1×1 squares is lighter for the browser than many <rect>s.
  let d = "";
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => { if (ch === "#") d += `M${x} ${y}h1v1h-1z`; });
  });
  return (
    <svg width={size} height={(size * h) / w} viewBox={`0 0 ${w} ${h}`}
      shapeRendering="crispEdges" aria-hidden="true" focusable="false" style={{ display: "block", ...style }}>
      <path d={d} fill={color} />
    </svg>
  );
}

const MOON = [
  "..####...",
  ".###.....",
  "###......",
  "###......",
  "###......",
  "###......",
  "####...##",
  ".#######.",
  "..#####..",
];
const SUN = [
  "....#....",
  ".#.....#.",
  "...###...",
  "..#####..",
  "#.#####.#",
  "..#####..",
  "...###...",
  ".#.....#.",
  "....#....",
];
// "System": half outline, half filled, like the ◐ glyph it replaces.
const HALF = [
  "..#####..",
  ".#...###.",
  "#....####",
  "#....####",
  "#....####",
  "#....####",
  "#....####",
  ".#...###.",
  "..#####..",
];
export const ICON_PERSON = [
  "...###...",
  "..#####..",
  "..#####..",
  "..#####..",
  "...###...",
  ".........",
  ".#######.",
  "#########",
  "#########",
];
export const ICON_HELP = [
  ".#####.",
  "##...##",
  ".....##",
  "...###.",
  "...##..",
  ".......",
  "...##..",
];
export const ICON_CLOSE = [
  "##.....##",
  "###...###",
  ".###.###.",
  "..#####..",
  "...###...",
  "..#####..",
  ".###.###.",
  "###...###",
  "##.....##",
];
export const ICON_ENLARGE = [
  "####.####",
  "##.....##",
  "#.#...#.#",
  "#.......#",
  ".........",
  "#.......#",
  "#.#...#.#",
  "##.....##",
  "####.####",
];

/** The square yellow ✕ in the top-right corner of every pop-up. Its parent
 *  must be `position: relative` so "absolute" places it in that corner. */
export function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button onClick={onClick} className="px-icon-btn" aria-label="Close"
      style={{ position: "absolute", top: 10, right: 10, zIndex: 2 }}>
      <PixelArt rows={ICON_CLOSE} size={16} />
    </button>
  );
}

/** A square on/off switch (daily reminder, analytics). role="switch" plus
 *  aria-checked is what tells a screen reader "this is a toggle, and it's on".
 *  Off: empty track, navy knob on the left. On: cobalt track, yellow knob
 *  slid to the right, so the state reads by position AND colour. */
export function PixelSwitch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return (
    <button onClick={onClick} role="switch" aria-checked={on} aria-label={label}
      style={{
        position: "relative", width: 52, height: 30, flexShrink: 0, boxSizing: "border-box",
        border: "3px solid var(--line)", borderRadius: 0, padding: 0, cursor: "pointer",
        background: on ? "var(--blue)" : "var(--ink)", transition: "background .15s ease",
      }}>
      <span style={{
        position: "absolute", top: 3, left: on ? 27 : 3, width: 16, height: 18,
        background: on ? "var(--accent)" : "var(--line)", transition: "left .15s steps(3)",
      }} />
    </button>
  );
}

/** Theme button icon: a moon in light mode (tap for dark), a sun in dark
 *  mode, and a half-circle when following the phone's setting. The cycle
 *  itself (light → dark → system) is unchanged; see src/adapters/browser/theme.ts. */
export function ThemeIcon({ mode, size = 20 }: { mode: ThemeMode; size?: number }) {
  return <PixelArt rows={mode === "light" ? MOON : mode === "dark" ? SUN : HALF} size={size} />;
}

// ── 12 Days of Christmas countdown ──────────────────────────────────────────
// A 7×7 pixel star.
const ICON_STAR = [
  "...#...",
  "...#...",
  "#######",
  ".#####.",
  "..###..",
  ".##.##.",
  "##...##",
];

/** "Day 7 of 12" with a pixel star, for 14-25 December. Shows only when the
 *  puzzle is tagged christmas AND the date falls in the countdown, so it can
 *  never appear on a normal day, even with the ?season= preview on.
 *  Same chip shape as the difficulty tag next to it in the game. */
export function TwelveDaysChip({ summary, style }: {
  summary: { theme: string | null; date: string } | null | undefined;
  style?: CSSProperties;
}) {
  const day = seasonFor(summary) === "christmas" && summary ? twelveDaysOfChristmas(summary.date) : null;
  if (!day) return null;
  return (
    <span style={{
      display: "inline-flex", alignItems: "center", gap: 6,
      background: "var(--tag-bg)", color: "var(--tag-fg)",
      fontFamily: "var(--font-display), monospace", fontSize: 12, lineHeight: 1,
      padding: "7px 8px", letterSpacing: "0.5px", whiteSpace: "nowrap",
      ...style,
    }}>
      <PixelArt rows={ICON_STAR} size={11} />
      Day {day} of 12
    </span>
  );
}

// ── Hearts ──────────────────────────────────────────────────────────────────
// A 7×6 pixel heart. Same crispEdges trick as above.
export function PixelHeart({ filled, size = 18 }: { filled: boolean; size?: number }) {
  return (
    <svg width={size} height={(size * 6) / 7} viewBox="0 0 7 6" shapeRendering="crispEdges"
      aria-hidden="true" focusable="false" style={{ display: "block" }}>
      <path d="M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z"
        fill={filled ? "var(--heart)" : "var(--heart-empty)"}
        style={{ transition: "fill .3s ease" }} />
    </svg>
  );
}

/** A row of `total` hearts, the first `left` of them full, plus a label.
 *  Screen readers get one sentence ("3 of 5 guesses left") instead of five
 *  separate pictures.
 *  `breakIndex`: the heart that was JUST used up. It breaks into falling
 *  pixels (HeartShards) on top of the empty heart. Leave it out for no effect,
 *  e.g. when the page loads a game that was already part-played. */
export function Hearts({ left, total, label, size = 18, style, breakIndex = null }: {
  left: number;
  total: number;
  label: string;       // visible text, e.g. "3 guesses left"
  size?: number;
  style?: CSSProperties;
  breakIndex?: number | null;
}) {
  return (
    <div role="img" aria-label={`${left} of ${total} guesses left`}
      style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 10, ...style }}>
      <div style={{ display: "flex", gap: 5 }}>
        {Array.from({ length: total }, (_, i) => (
          // position: relative gives the shards a box to sit in, exactly over this heart.
          <span key={i} style={{ position: "relative", display: "block" }}>
            <PixelHeart filled={i < left} size={size} />
            {i === breakIndex && <HeartShards size={size} />}
          </span>
        ))}
      </div>
      <span aria-hidden="true" style={{ fontFamily: "var(--font-display), monospace", fontSize: 13, color: "var(--cream)" }}>
        {label}
      </span>
    </div>
  );
}

// ── Logo ────────────────────────────────────────────────────────────────────
// One colour with a hard offset shadow, like a sticker on an arcade cabinet.
export function Logo({ size, shadow, style }: { size: string | number; shadow: number; style?: CSSProperties }) {
  return (
    <span style={{
      fontFamily: "var(--font-display), monospace",
      fontWeight: 700,
      fontSize: size,
      lineHeight: 1,
      color: "var(--logo)",
      textShadow: `${shadow}px ${shadow}px 0 var(--logo-shadow)`,
      display: "inline-block",
      ...style,
    }}>
      PICXLE
    </span>
  );
}

// ── Pixelated pictures (home page demo) ─────────────────────────────────────
// The same two steps the game uses: download the image once and draw it onto a
// square "master" canvas, then draw that master at any blockiness you like.
// Doing the download once means six thumbnails cost one network request.

/** Loads `src` and returns its square master canvas (null until loaded). */
export function useMasterImage(src: string): HTMLCanvasElement | null {
  const [master, setMaster] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let cancelled = false; // ignore a late load if the page has moved on
    const img = new Image();
    img.onload = () => { if (!cancelled) setMaster(prepareMaster(img, "")); }; // "" = crop to a square
    img.src = src;
    return () => { cancelled = true; };
  }, [src]);
  return master;
}

/** Draws `master` as a res×res grid of blocks, `size` CSS px square. */
export function PixelImage({ master, res, size, displaySize, label }: {
  master: HTMLCanvasElement | null;
  res: number;
  size: number;          // the largest it's shown at; sets the canvas resolution
  displaySize?: string;  // optional CSS size to show it at instead, e.g. "var(--lp-demo)"
  label?: string; // describe it for screen readers; omit if decorative
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (master && ref.current) drawPixelated(ref.current, master, res);
  }, [master, res]);
  return (
    // The canvas has twice as many real pixels as CSS pixels so the full-res
    // thumbnail stays crisp on phone screens (which pack 2–3 pixels per CSS px).
    <canvas ref={ref} width={size * 2} height={size * 2}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
      style={{ width: displaySize ?? size, height: displaySize ?? size, display: "block", imageRendering: "pixelated", background: "var(--ink2)" }} />
  );
}
