// The game's "Cabinet" look and its motion, redrawn for video frames.
//
// The app draws these with React + CSS. A video has no browser, so each piece is
// rebuilt here as plain SVG shapes that sharp turns into pixels. The SHAPES go in the
// PNG frames; any TEXT on top of them (the "12x12" tag, the category, "4 GUESSES LEFT")
// is drawn later by ffmpeg's drawtext, because librsvg mangles glyph paths (see
// endCardText in makeclip.js). So every box below comes with the numbers drawtext
// needs to put its text in the right place.
//
// Everything is measured in the game's own CSS pixels and scaled by k = imageSize/300
// (the game's canvas is 300px wide), so the card, tag and hearts keep the proportions
// they have on a phone.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import opentype from "opentype.js";
import { COLOUR, FONT, CABINET, MOTION } from "./config.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
let displayFont = null;
const display = () => (displayFont ??= opentype.parse(fs.readFileSync(path.join(HERE, FONT.display)).buffer));
/** How wide `text` is in the display (Silkscreen) font at `size` px. */
export const textWidth = (text, size) => display().getAdvanceWidth(text, size);

// Colours are read from COLOUR at DRAW time, never copied into constants up here:
// applySeason() in config.js swaps COLOUR for Snow day after this file has loaded,
// and a copy taken at load time would keep the old Cabinet colour.

// The game's 7x6 pixel heart (PixelHeart in components/cabinet.tsx).
export const HEART_PATH = "M1 0h2v1h1V0h2v1h1v2H6v1H5v1H4v1H3V5H2V4H1V3H0V1h1z";
export const TOTAL_HEARTS = 5;
export const heartsLabel = (left) => `${left} GUESS${left === 1 ? "" : "ES"} LEFT`;

/** Where everything sits, for one layout (vertical video or square GIF). */
export function geometry(V, L) {
  const k = L.imageSize / 300;
  const img = { x: Math.round((V.width - L.imageSize) / 2), y: L.imageTop, size: L.imageSize };
  const border = Math.round(CABINET.border * k);
  const shadow = Math.round(CABINET.shadow * k);

  // Hearts: a whole multiple of 7 wide, so each sprite pixel is a whole number of video
  // pixels and the edges stay hard instead of smearing across two.
  const hs = Math.max(7, Math.round((CABINET.heart * k) / 7) * 7);
  const hh = (hs * 6) / 7;
  const gap = Math.round(CABINET.heartGap * k);
  const labelGap = Math.round(CABINET.labelGap * k);
  const labelFont = Math.round(CABINET.labelFont * k);
  // Centre the row on its WIDEST label, so the hearts don't shuffle sideways each time
  // "5 GUESSES LEFT" becomes "1 GUESS LEFT".
  const heartsW = TOTAL_HEARTS * hs + (TOTAL_HEARTS - 1) * gap;
  const rowW = heartsW + labelGap + textWidth(heartsLabel(5), labelFont);
  const x0 = Math.round((V.width - rowW) / 2);
  const hearts = { x0, cy: L.heartsY, size: hs, h: hh, gap, labelX: x0 + heartsW + labelGap, labelFont };

  const t = CABINET.tag;
  const tag = { x: img.x + Math.round(t.inset * k), y: img.y + Math.round(t.inset * k),
    border: Math.round(t.border * k), padX: Math.round(t.padX * k), padY: Math.round(t.padY * k), font: Math.round(t.font * k) };
  tag.h = tag.font + 2 * tag.padY + 2 * tag.border;

  const scale = V.height > 1500 ? 1 : 0.72;
  const c = CABINET.chip;
  const chip = { y: L.categoryY, font: Math.round(c.font * scale), border: Math.round(c.border * scale),
    padX: Math.round(c.padX * scale), padY: Math.round(c.padY * scale) };
  chip.h = chip.font + 2 * chip.padY + 2 * chip.border;

  return { k, img, border, shadow, hearts, tag, chip };
}

/** The resolution tag's box for `text` ("12x12"). Text is centred in it by drawtext. */
export function tagBox(G, text) {
  const { tag } = G;
  return { x: tag.x, y: tag.y, w: Math.round(textWidth(text, tag.font) + 2 * tag.padX + 2 * tag.border), h: tag.h };
}
/** The category chip's box, centred across the frame. */
export function chipBox(G, V, text) {
  const { chip } = G;
  const w = Math.round(textWidth(text, chip.font) + 2 * chip.padX + 2 * chip.border);
  return { x: Math.round((V.width - w) / 2), y: chip.y, w, h: chip.h };
}

// ── SVG pieces ────────────────────────────────────────────────────────────────
// A filled rect with an inset border, drawn as two rects (outer = border colour, inner =
// fill) because an SVG stroke straddles the edge and would blur half a pixel each side.
const boxed = (b, bw, fill, line) =>
  `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" fill="${line}"/>` +
  `<rect x="${b.x + bw}" y="${b.y + bw}" width="${b.w - 2 * bw}" height="${b.h - 2 * bw}" fill="${fill}"/>`;

/**
 * Candy-cane stripes, the Snow day replacement for a flat hard shadow. Same recipe
 * as the app's `repeating-linear-gradient(135deg, red 0 8px, white 8px 16px)`, scaled
 * by k. An SVG <pattern> tiles one red + one white band; rotating the tile 45deg gives
 * the same diagonal as CSS's 135deg.
 */
export function stripesDefs(id, k) {
  const [a, b] = COLOUR.stripes;
  const band = Math.round(8 * k), tile = band * 2;
  return `<defs><pattern id="${id}" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">` +
    `<rect width="${band}" height="${tile}" fill="${a}"/><rect x="${band}" width="${band}" height="${tile}" fill="${b}"/></pattern></defs>`;
}
/** The shadow's fill: stripes in Snow day (with their <defs>), flat colour otherwise. */
export function shadowFill(id, k) {
  return COLOUR.stripes ? { defs: stripesDefs(id, k), fill: `url(#${id})` } : { defs: "", fill: COLOUR.shadow };
}

/** The card behind the image: hard shadow (or candy cane), then the navy border. */
export function cardSvg(G) {
  const { img, border: b, shadow: s } = G;
  const outer = img.size + 2 * b;
  const sh = shadowFill("cardStripes", G.k);
  return sh.defs + `<rect x="${img.x - b + s}" y="${img.y - b + s}" width="${outer}" height="${outer}" fill="${sh.fill}"/>` +
    `<rect x="${img.x - b}" y="${img.y - b}" width="${outer}" height="${outer}" fill="${COLOUR.line}"/>`;
}

/**
 * Snow day: a light scatter of square flakes over the background (the app's falling
 * snow, frozen — each beat is a still frame). Seeded, so every frame of every clip puts
 * the flakes in the same places and nothing flickers between beats. Flakes that would
 * land under the card are skipped; the card covers them anyway.
 */
export function snowSvg(V, G) {
  if (!COLOUR.snow) return "";
  let seed = 1225; // same seed as components/Snow.tsx
  const rand = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const sizes = [8, 10, 14];
  const { img, border: b, shadow: s } = G;
  let out = "";
  for (let i = 0; i < 46; i++) {
    const x = rand() * V.width, y = rand() * V.height, size = sizes[Math.floor(rand() * 3)], op = 0.45 + rand() * 0.5;
    const underCard = x > img.x - b - 20 && x < img.x + img.size + b + s + 20 && y > img.y - b - 20 && y < img.y + img.size + b + s + 20;
    if (!underCard) out += `<rect x="${Math.round(x)}" y="${Math.round(y)}" width="${size}" height="${size}" fill="${COLOUR.snow}" opacity="${op.toFixed(2)}"/>`;
  }
  return out;
}
export const tagSvg = (G, box) => boxed(box, G.tag.border, COLOUR.accent, COLOUR.line);
export const chipSvg = (G, box) => boxed(box, G.chip.border, COLOUR.panel, COLOUR.line);

// The heart's four quarters and which way each falls (SHARDS in components/motion.tsx).
const SHARDS = [
  { x: 0, y: 0, dx: -7, dy: 14 },
  { x: 0.5, y: 0, dx: 6, dy: 16 },
  { x: 0, y: 0.5, dx: -4, dy: 20 },
  { x: 0.5, y: 0.5, dx: 8, dy: 22 },
];
// CSS steps(n): the animation jumps in n equal steps instead of gliding. Returns the
// progress (0..1) the browser would show at time t of a `ms`-long animation.
export const stepped = (t, ms, n) => Math.floor(Math.min(1, Math.max(0, t / ms)) * n) / n;

/**
 * The hearts row. The first `left` hearts are full. `breaking` is the index of the heart
 * that was just used up, and `t` how many ms into its 400ms break we are: it shows as an
 * empty heart with four red pixels dropping off it, exactly like the game.
 */
export function heartsSvg(G, left, { breaking = null, t = 0 } = {}) {
  const { x0, cy, size, h, gap } = G.hearts;
  const top = Math.round(cy - h / 2), px = size / 7;
  let out = "";
  for (let i = 0; i < TOTAL_HEARTS; i++) {
    const x = x0 + i * (size + gap);
    out += `<path transform="translate(${x} ${top}) scale(${px})" d="${HEART_PATH}" fill="${i < left ? COLOUR.heart : COLOUR.heartEmpty}"/>`;
    if (i === breaking) {
      const p = stepped(t, MOTION.shardMs, MOTION.shardSteps);
      if (p < 1) {
        const piece = Math.round(size / 2.6), k = size / 18;
        for (const s of SHARDS) {
          const sx = x + s.x * size + (size / 2 - piece) / 2 + s.dx * k * p;
          const sy = top + s.y * h + s.dy * k * p;
          out += `<rect x="${Math.round(sx)}" y="${Math.round(sy)}" width="${piece}" height="${piece}" fill="${COLOUR.heart}" opacity="${(1 - p).toFixed(3)}"/>`;
        }
      }
    }
  }
  return out;
}

// The win burst's 14 squares (BURST_BITS in components/motion.tsx), same formula.
const burstColours = () => [COLOUR.accent, COLOUR.green, COLOUR.heart]; // read at draw time (Snow day)
const BURST_BITS = Array.from({ length: 14 }, (_, i) => {
  const wobble = ((i * 37) % 11) / 11;
  const angle = (i / 14) * Math.PI * 2 + wobble * 0.4;
  const distance = 110 + Math.round(wobble * 70);
  return { dx: Math.cos(angle) * distance, dy: Math.sin(angle) * distance, size: 6 + (i % 3) * 2, colourIndex: i % 3 };
});
/** The burst at time t: squares fly out from (cx, cy), shrink to half and fade. */
export function burstSvg(cx, cy, t, scale = MOTION.burstScale) {
  const p = stepped(t, MOTION.burstMs, MOTION.burstSteps);
  if (p >= 1) return "";
  const opacity = p < 0.7 ? 1 : 1 - (p - 0.7) / 0.3; // keyframe: opaque until 70%, then fade
  return BURST_BITS.map((b) => {
    const s = b.size * scale * (1 - 0.5 * p);
    const x = cx + b.dx * scale * p - s / 2, y = cy + b.dy * scale * p - s / 2;
    return `<rect x="${Math.round(x)}" y="${Math.round(y)}" width="${Math.round(s)}" height="${Math.round(s)}" fill="${burstColours()[b.colourIndex]}" opacity="${opacity.toFixed(3)}"/>`;
  }).join("");
}

// ── the re-tune ───────────────────────────────────────────────────────────────
/** How many of the 7 bands are tuned in at t ms (same as bandsShown in pixel-motion.ts). */
export function bandsShown(t) {
  if (t < 0) return 0;
  return Math.min(MOTION.retuneBands, Math.floor(t / (MOTION.retuneMs / MOTION.retuneBands)) + 1);
}

/**
 * One frame of the re-tune from `before` to `after` (both square PNG buffers of `size`).
 * While it runs, the top part shows the sharper picture with a yellow scanline at its
 * leading edge. Then one brighter frame (the flicker), then the clean picture.
 * `flickered` tells it whether the bright frame has already been shown.
 */
export async function retuneImage(before, after, size, t, flickered) {
  if (t < MOTION.retuneMs) {
    const y = Math.round((size * bandsShown(t)) / MOTION.retuneBands);
    const line = Math.max(2, Math.round((MOTION.scanlinePx * size) / 300));
    const top = await sharp(after).extract({ left: 0, top: 0, width: size, height: y }).toBuffer();
    const scan = Buffer.from(`<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="${Math.max(0, y - line)}" width="${size}" height="${line}" fill="${COLOUR.accent}"/></svg>`);
    return sharp(before).composite([{ input: top, left: 0, top: 0 }, { input: scan, left: 0, top: 0 }]).png().toBuffer();
  }
  if (!flickered) {
    const flash = Buffer.from(`<svg width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg"><rect width="${size}" height="${size}" fill="${MOTION.flash}"/></svg>`);
    return sharp(after).composite([{ input: flash, left: 0, top: 0 }]).png().toBuffer();
  }
  return after;
}
