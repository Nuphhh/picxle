// Canvas motion for the signature mechanic: the picture getting sharper.
//
//   playRetune  every miss. The sharper picture "tunes in" from top to bottom
//               in a few bands, with a yellow scanline at the leading edge,
//               like an old TV finding the channel. Then one bright frame.
//   playReveal  the game just ended. Race through every step that's left
//               (19 → 29 → 45 → full) so the player sees the whole thing
//               resolve, then call `onLand` for the celebration.
//
// Both draw with requestAnimationFrame: the browser calls our function once
// per screen refresh (~60 times a second), and we work out from the elapsed
// time what that frame should show. Both return a `cancel` function. React
// calls it when `res` changes again mid-animation, so a new animation always
// replaces the old one cleanly instead of two fighting over the canvas.
//
// None of this changes the game itself: the guess is already recorded and the
// input is already usable before the first frame is drawn.
import { FULL_RES, RES_STEPS } from "@/src/domain/rules";
import { drawPixelated } from "./pixelate";

export const RETUNE_MS = 180;   // the whole tune-in
export const RETUNE_BANDS = 7;  // how many horizontal strips it arrives in
export const REVEAL_STEP_MS = 90; // each resolution step in the end-of-game race
const SCANLINE_PX = 3;          // in canvas pixels (the canvas is 300px inside)

type Cancel = () => void;
const NOOP: Cancel = () => {};

/**
 * How many bands of the new picture show at `elapsed` ms. Whole bands only,
 * so the picture snaps in strip by strip (stepped, arcade-style) instead of
 * sliding smoothly. Band 1 shows straight away; all of them by the end.
 */
export function bandsShown(elapsed: number, duration = RETUNE_MS, bands = RETUNE_BANDS): number {
  if (elapsed < 0) return 0;
  return Math.min(bands, Math.floor(elapsed / (duration / bands)) + 1);
}

/**
 * The resolutions to race through when the game ends at `fromRes`: every
 * step sharper than where the player was, then the full picture.
 * e.g. from 19 → [29, 45, FULL_RES].
 */
export function revealSteps(fromRes: number, steps: readonly number[] = RES_STEPS): number[] {
  return [...steps.filter((s) => s > fromRes), FULL_RES];
}

/** How long the race in playReveal takes before it lands, in ms. */
export const revealDuration = (fromRes: number) => (revealSteps(fromRes).length - 1) * REVEAL_STEP_MS;

/** Run `frame(elapsedMs)` every screen refresh until it returns false. */
function animate(frame: (elapsed: number) => boolean): Cancel {
  if (typeof requestAnimationFrame !== "function") {
    frame(Number.POSITIVE_INFINITY); // no animation support: jump to the end
    return NOOP;
  }
  let id = 0;
  let start: number | null = null;
  const tick = (now: number) => {
    start ??= now; // time is measured from the first frame we actually draw
    if (frame(now - start)) id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}

/** A theme colour from globals.css. Canvas can't read var(--x), so resolve it. */
function themeColour(name: string, fallback: string): string {
  try {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
  } catch {
    return fallback;
  }
}

/** Draw `src` at `res` onto a fresh off-screen canvas the same size as `like`. */
function renderOffscreen(like: HTMLCanvasElement, src: CanvasImageSource, res: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = like.width;
  c.height = like.height;
  drawPixelated(c, src, res);
  return c;
}

/** The re-tune: `fromRes` → `toRes`, top to bottom. See the top of the file. */
export function playRetune(target: HTMLCanvasElement, src: CanvasImageSource, fromRes: number, toRes: number): Cancel {
  const ctx = target.getContext("2d");
  if (!ctx) {
    drawPixelated(target, src, toRes);
    return NOOP;
  }
  // Draw both pictures ONCE up front, off screen. Each animation frame then
  // only copies pixels, which is very cheap, even on a low-end phone.
  const before = renderOffscreen(target, src, fromRes);
  const after = renderOffscreen(target, src, toRes);
  const { width: w, height: h } = target;
  const scanline = themeColour("--accent", "#ffd23f");
  const flash = themeColour("--flash", "rgba(232, 235, 255, 0.6)");
  let flickered = false;

  return animate((elapsed) => {
    ctx.imageSmoothingEnabled = false;
    if (elapsed < RETUNE_MS) {
      const y = Math.round((h * bandsShown(elapsed)) / RETUNE_BANDS);
      ctx.drawImage(before, 0, 0);
      ctx.drawImage(after, 0, 0, w, y, 0, 0, w, y); // the part that's tuned in
      ctx.fillStyle = scanline;
      ctx.fillRect(0, Math.max(0, y - SCANLINE_PX), w, SCANLINE_PX); // its leading edge
      return true;
    }
    ctx.drawImage(after, 0, 0);
    if (!flickered) {
      // One frame (~16ms) a little brighter, then the clean picture on the next.
      ctx.fillStyle = flash;
      ctx.fillRect(0, 0, w, h);
      flickered = true;
      return true;
    }
    return false;
  });
}

/** The end-of-game race to full resolution. Calls `onLand` as the full
 *  picture appears. */
export function playReveal(target: HTMLCanvasElement, src: CanvasImageSource, fromRes: number, onLand: () => void): Cancel {
  const steps = revealSteps(fromRes);
  if (!target.getContext("2d")) {
    drawPixelated(target, src, FULL_RES);
    onLand();
    return NOOP;
  }
  let drawn = -1;
  return animate((elapsed) => {
    const i = Math.min(steps.length - 1, Math.floor(elapsed / REVEAL_STEP_MS));
    if (i !== drawn) {
      drawPixelated(target, src, steps[i]); // only redraw when the step changes
      drawn = i;
    }
    if (i === steps.length - 1) {
      onLand();
      return false;
    }
    return true;
  });
}
