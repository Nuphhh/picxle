#!/usr/bin/env node
// Picxle reveal-clip generator.
//
//   node makeclip.js                          # yesterday's puzzle -> vertical mp4 (silent, no reveal)
//   node makeclip.js --puzzle 2026-07-27      # a specific day
//   node makeclip.js --music track.mp3 ...    # bake normalised audio instead of silent
//   node makeclip.js --reveal                 # full pause + reveal + end card
//   node makeclip.js --variant native         # no baked text at all (add text/sound in TikTok)
//   node makeclip.js --promo --gif            # evergreen advert + a square GIF
//
// TikTok DEFAULT: frame 0 already shows the puzzle (no intro), silent, and it stops
// on the last pixelated stage with "Answer in the comments" — no full reveal, no
// logo card. That protects watch-time (the thing TikTok promotes on) and pushes
// people to comment their guess. The answer is never on the video; put it in a
// pinned comment.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";
import sharp from "sharp";
import ffmpeg from "ffmpeg-static";
import opentype from "opentype.js";
import {
  VIDEO, GIF, COLOUR, FONT, COPY as BASE_COPY, PROMO,
  BEATS, GIF_BEATS, LAYOUT, GIF_LAYOUT, BARS, MUSIC, TRACKS, ENCODE, LOUDNORM, applySeason,
} from "./config.js";
import { exactStages } from "./exact.js";
import { geometry, tagBox, chipBox, cardSvg, tagSvg, chipSvg, heartsSvg, heartsLabel, snowSvg, shadowFill } from "./cabinet.js";

// Exported (below) so sibling generators — makegauntlet.js — compose frames with the
// EXACT same primitives. A second copy of the frame/footer/end-card code would drift,
// and two clip formats that don't look like the same brand is worse than the coupling.
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TMP = path.join(HERE, "tmp");
export const OUT = path.join(HERE, "out");
export const rel = (f) => path.relative(HERE, f).replace(/\\/g, "/");
export const ff = (args) => { const r = spawnSync(ffmpeg, args, { cwd: HERE }); return (r.stderr?.toString() || "") + (r.stdout?.toString() || ""); };

const PROMO_MODE = process.argv.includes("--promo");
const COPY = PROMO_MODE ? { ...BASE_COPY, ...PROMO } : BASE_COPY;

// ── the game's pixelation ────────────────────────────────────────────────────
export const RES_STEPS = [8, 12, 19, 29, 45];
const MASTER = 440;

async function stageImage(srcBuf, res, size) {
  // sharp COLLAPSES chained .resize() calls into the last one — two passes.
  const master = await sharp(srcBuf, { limitInputPixels: false })
    .resize(MASTER, MASTER, { fit: "cover", position: "centre" }).toBuffer();
  const small = await sharp(master).resize(res, res, { fit: "fill" }).toBuffer();
  return sharp(small).resize(size, size, { kernel: "nearest" }).png().toBuffer();
}
export async function exactStageImages(srcBuf, size, isFlag) {
  const stages = await exactStages(srcBuf, RES_STEPS, { isFlag });
  return Promise.all(stages.map(({ res, rgb }) =>
    sharp(rgb, { raw: { width: res, height: res, channels: 3 } })
      .resize(size, size, { kernel: "nearest" }).png().toBuffer()));
}
export const sharpImage = (srcBuf, size) =>
  sharp(srcBuf, { limitInputPixels: false })
    .resize(size, size, { fit: "cover", position: "centre" }).png().toBuffer();

// ── text (ffmpeg drawtext — see endCardText for why NOT SVG glyph paths) ─────
export const esc = (s) => String(s).replace(/'/g, "’").replace(/([:\\%])/g, "\\$1");
export function drawtext({ text, font, size, colour, y, x = "(w-text_w)/2", scrim = false, shadow = null }) {
  const parts = [
    `text='${esc(text)}'`, `fontfile=${font}`, `fontsize=${size}`,
    `fontcolor=${colour}`, `x=${x}`, `y=${y}`,
  ];
  if (scrim) parts.push(`box=1`, `boxcolor=${COLOUR.bg}@${LAYOUT.scrimOpacity}`, `boxborderw=26`);
  // A HARD offset shadow (no blur), like the app logo's CSS text-shadow: { colour, px }.
  if (shadow) parts.push(`shadowcolor=${shadow.colour}`, `shadowx=${shadow.px}`, `shadowy=${shadow.px}`);
  return `drawtext=${parts.join(":")}`;
}
export const loadFont = (r) => opentype.parse(fs.readFileSync(path.join(HERE, r)).buffer);

// ── frame composition ───────────────────────────────────────────────────────
export const roundedMask = (size, r) =>
  Buffer.from(`<svg width="${size}" height="${size}"><rect width="${size}" height="${size}" rx="${r}" ry="${r}" fill="#fff"/></svg>`);

export function sharpnessBars(V, L, filledUpTo, done) {
  const { width: bw, gap, heights } = BARS;
  const total = heights.length * bw + (heights.length - 1) * gap;
  let x = (V.width - total) / 2;
  return heights.map((h, i) => {
    const on = done || i <= filledUpTo;
    const fill = done ? COLOUR.green : on ? COLOUR.blue : COLOUR.line;
    const rct = `<rect x="${Math.round(x)}" y="${L.barsBaseline - h}" width="${bw}" height="${h}" rx="4" fill="${fill}"/>`;
    x += bw + gap;
    return rct;
  }).join("");
}

/**
 * One still frame, dressed as the game's Cabinet screen (shapes from cabinet.js).
 *
 * Options:
 *   res     "12x12" / "FULL": the yellow resolution tag in the image's top-left corner
 *   chip    category text for the chip above the card
 *   hearts  how many hearts are still full (0-5). Pass null for no hearts row.
 *           Leave it OUT entirely and you get the old SHARPNESS bars instead; that is
 *           what makegauntlet.js still uses, because a gauntlet is five subjects, not
 *           five guesses at one, so "guesses left" would be a lie there.
 *   cta     draw the chevron under the comment ask
 *
 * The PNG holds only SHAPES. The words that sit on them (tag, chip, hearts label) are
 * RETURNED as drawtext filters for the caller to burn in with ffmpeg, because librsvg
 * mangles glyph paths (see endCardText). Shape and text both take their positions
 * from the same geometry(), which is what keeps the text inside its box.
 */
export async function frame(V, L, imageBuf, file, { stage = null, done = false, cta = false, res = null, chip = null, hearts } = {}) {
  const G = geometry(V, L);
  const tag = res ? tagBox(G, res) : null;
  const chipB = chip ? chipBox(G, V, chip) : null;

  // The 👇 the comment CTA wants has no glyph in the brand fonts, so draw a vector
  // chevron instead. It sits in the top margin above the image, just under the text.
  // Square caps and joins: rounded ones are the one soft shape on a hard-edged screen.
  const cx = V.width / 2, cy = L.chevronY;
  const chevron = cta
    ? `<path d="M ${cx - 30} ${cy} L ${cx} ${cy + 26} L ${cx + 30} ${cy}" fill="none" stroke="${COLOUR.blue}" stroke-width="8" stroke-linecap="square" stroke-linejoin="miter"/>`
    : "";
  const meter = hearts === undefined ? sharpnessBars(V, L, stage ?? -1, done)
    : hearts === null ? "" : heartsSvg(G, hearts);

  const svg = (body) => Buffer.from(`<svg width="${V.width}" height="${V.height}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`);
  await sharp({ create: { width: V.width, height: V.height, channels: 4, background: COLOUR.bg } })
    .composite([
      { input: svg(snowSvg(V, G) + cardSvg(G)), left: 0, top: 0 }, // (Snow day flakes) + shadow + navy border
      { input: imageBuf, left: G.img.x, top: G.img.y },            // the picture, square-cornered
      { input: svg((tag ? tagSvg(G, tag) : "") + (chipB ? chipSvg(G, chipB) : "") + meter + chevron), left: 0, top: 0 },
    ])
    .png().toFile(file);

  // Text for the shapes above. y = box top + (box height - text_h)/2 centres it using
  // ffmpeg's own measurement of the rendered text, the same trick as the end-card pill.
  const texts = [];
  const inBox = (b, text, size, colour = COLOUR.text) => drawtext({
    text, font: FONT.display, size, colour,
    x: `${b.x}+(${b.w}-text_w)/2`, y: `${b.y}+(${b.h}-text_h)/2`,
  });
  if (tag) texts.push(inBox(tag, res, G.tag.font, COLOUR.onAccent)); // navy on yellow; white on Snow day red
  if (chipB) texts.push(inBox(chipB, chip, G.chip.font));
  if (hearts !== undefined && hearts !== null) {
    texts.push(drawtext({ text: heartsLabel(hearts), font: FONT.display, size: G.hearts.labelFont, colour: COLOUR.text,
      x: String(G.hearts.labelX), y: `${G.hearts.cy}-text_h/2` }));
  }
  return texts;
}

export function footerText(V, L) {
  const mono = loadFont(FONT.mono);
  const size = V.height > 1500 ? 30 : 26;
  const cell = mono.getAdvanceWidth("M", size);
  const tail = ` ${COPY.footerSep} ${COPY.ctaUrl}`;
  const x0 = (V.width - (6 + tail.length) * cell) / 2;
  const at = (n) => String(Math.round(x0 + n * cell));
  const y = String(L.footerY);
  return [
    drawtext({ text: "PIC", font: FONT.mono, size, colour: COLOUR.textDim, y, x: at(0) }),
    drawtext({ text: "X", font: FONT.mono, size, colour: COLOUR.blue, y, x: at(3) }),
    drawtext({ text: "LE", font: FONT.mono, size, colour: COLOUR.textDim, y, x: at(4) }),
    drawtext({ text: tail.trimStart(), font: FONT.mono, size, colour: COLOUR.textDim, y, x: at(7) }),
  ];
}

// End card — wordmark as three positioned drawtext calls (opentype for metrics only;
// SVG glyph paths mangle under librsvg). --reveal / GIF only.
// The URL sits in a solid blue pill so the card reads as a call to action, not a caption.
// The pill is SVG (drawn in endCardFrame) and the URL is drawtext over it (endCardText), so
// both take their numbers from here — the pill is sized off the URL's real advance width.
export function endCardGeometry(V) {
  const markSize = V.height > 1500 ? 150 : 118, markY = Math.round(V.height * 0.46);
  const urlSize = Math.round(markSize * 0.32);
  const urlW = loadFont(FONT.mono).getAdvanceWidth(BASE_COPY.ctaUrl, urlSize);
  const pillH = Math.round(urlSize * 2.1), pillW = Math.round(urlW + urlSize * 2.2);
  const pillY = Math.round(markY + markSize * 1.36);
  // Centred with ffmpeg's own measured text_h (an expression drawtext evaluates per frame)
  // rather than a guessed ratio — the guess left the URL riding high in the pill.
  const urlY = `${pillY}+(${pillH}-text_h)/2`;
  return { markSize, markY, urlSize, urlY, pillW, pillH, pillY };
}
export function endCardText(V) {
  const { markSize, markY, urlSize, urlY } = endCardGeometry(V);
  const top = Math.round(markY - markSize * 0.78);
  // The app's own <Logo>: one colour (cobalt --logo) with a hard yellow --logo-shadow
  // offset down-right. The game header uses size 34 / shadow 3, so the shadow is ~1/11
  // of the type size.
  const logo = drawtext({ text: "PICXLE", font: FONT.display, size: markSize, colour: COLOUR.logo, y: String(top),
    shadow: { colour: COLOUR.logoShadow, px: Math.round(markSize / 11) } });
  return [
    logo,
    drawtext({ text: COPY.ctaTitle, font: FONT.display, size: markSize * 0.4, colour: COLOUR.text, y: String(markY + markSize * 0.73) }),
    drawtext({ text: COPY.ctaUrl, font: FONT.mono, size: urlSize, colour: COLOUR.pillText, y: String(urlY) }),
  ];
}
export async function endCardFrame(V, file) {
  const { markSize, markY, pillW, pillH, pillY } = endCardGeometry(V);
  // The URL "pill" is a square Cabinet button: cobalt face, hard navy shadow down-right.
  const shadow = Math.round(pillH / 8);
  const sh = shadowFill("pillStripes", 1.6); // candy cane on Snow day, like the app's red buttons
  const svg =`<svg width="${V.width}" height="${V.height}" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="g" cx="50%" cy="46%" r="60%">
      <stop offset="0%" stop-color="${COLOUR.panel}"/><stop offset="100%" stop-color="${COLOUR.bg}"/>
    </radialGradient></defs>${sh.defs}
    <rect width="${V.width}" height="${V.height}" fill="url(#g)"/>
    ${snowSvg(V, { img: { x: 0, y: 0, size: 0 }, border: 0, shadow: 0 })}
    <rect x="${(V.width - 180) / 2}" y="${Math.round(markY + markSize * 0.27)}" width="180" height="3" rx="1.5" fill="${COLOUR.blue}" opacity="0.55"/>
    <rect x="${Math.round((V.width - pillW) / 2) + shadow}" y="${pillY + shadow}" width="${pillW}" height="${pillH}" fill="${sh.fill}"/>
    <rect x="${Math.round((V.width - pillW) / 2)}" y="${pillY}" width="${pillW}" height="${pillH}" fill="${COLOUR.pill}"/>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(file);
}

// ── beats ─────────────────────────────────────────────────────────────────────
function buildBeats({ frames, revealFile, endFile, ctaFile, B, L, V, category, mode }) {
  const { reveal, native, gif } = mode;
  const big = V.height > 1500;
  const footer = native ? [] : footerText(V, L);
  const title = (text, size, colour = COLOUR.text, scrim = false) =>
    native ? null : drawtext({ text, font: FONT.display, size: big ? size : Math.round(size * 0.72), colour, y: String(L.titleY), scrim });
  // The guess counter and category used to be plain text here. They are now the hearts
  // row and the category chip, drawn by frame() as part of each stage's Cabinet screen.
  const kicker = (text, colour) => native ? null : drawtext({ text, font: FONT.mono, size: big ? 38 : 28, colour, y: String(L.categoryY) });
  // The comment CTA is TWO lines — "Leave your answer / in the comments" does not fit on one
  // at display ExtraBold 60 (see COPY.commentCTA).
  //
  // THE BLOCK IS LIFTED BY HALF A LINE, and that is the whole trick. frame() draws the blue
  // chevron at a FIXED y (categoryY + 4 = 304) because it used to sit under a single line at
  // titleY. Left alone, line 2 lands at 261 with a ~72px box and the chevron is drawn straight
  // through the word "comments". Raising the pair by 0.55 of a line puts the two of them in the
  // same optical band the one line occupied, so the chevron clears the descenders with ~10px
  // to spare and nothing in frame() has to know the CTA got longer.
  //
  // 1.18 leading is measured off the rendered glyph box, not the nominal point size; at 1.0 the
  // descenders of line 1 touch the caps of line 2.
  const ctaLines = (size) => {
    if (native) return [];
    const px = big ? size : Math.round(size * 0.72);
    const lead = Math.round(px * 1.18);
    const top = L.titleY - Math.round(lead * 0.55);
    return [COPY.commentCTA, COPY.commentCTA2].map((text, i) =>
      drawtext({ text, font: FONT.display, size: px, colour: COLOUR.text, y: String(top + i * lead) }));
  };
  const T = (...items) => items.filter(Boolean).concat(footer);

  // HOOK: flash 0 so frame 0 already contains the puzzle + prompt + category. A
  // (66px: Silkscreen is a wide pixel font; at 78 the hook nearly touched the frame edges.)
  // fade here is what makes TikTok see a blank opening and drop the video.
  const hook = { file: frames[0], dur: B.hook, flash: 0, texts: T(title(COPY.hook, 66)) };
  const stageBeats = (n) => frames.slice(1, 1 + n).map((f, i) => ({
    file: f, dur: B.stages[i] ?? B.stages.at(-1), flash: B.flash, texts: T(title(COPY.hook, 66)),
  }));

  if (gif) {
    return [
      hook, ...stageBeats(4),
      { file: revealFile, dur: B.reveal, flash: B.revealFlash, texts: T(title("Did you get it?", 72), kicker(COPY.revealKicker, COLOUR.green)) },
      { file: endFile, dur: B.endCard, flash: B.flash, texts: native ? [] : endCardText(V) },
    ];
  }
  if (reveal) {
    return [
      hook, ...stageBeats(4),
      { file: frames.at(-1), dur: B.pause, flash: 0, texts: T(title(COPY.pause, 66, COLOUR.blue, true)) },
      { file: revealFile, dur: B.reveal, flash: B.revealFlash, texts: T(title("Did you get it?", 72), kicker(COPY.revealKicker, COLOUR.green)) },
      { file: endFile, dur: B.endCard, flash: B.flash, texts: native ? [] : endCardText(V) },
    ];
  }
  // DEFAULT: hook + 3 sharpen stages + held final on the last pixelated stage with the
  // comment CTA, then (unless --no-end-card) the cream site card. Still no full reveal.
  return [
    hook, ...stageBeats(3),
    {
      file: native ? frames[4] : ctaFile, dur: B.finalHold, flash: B.flash,
      texts: native ? [] : T(...ctaLines(60)),
    },
    ...(endFile ? [{ file: endFile, dur: B.ctaCard, flash: B.flash, texts: endCardText(V) }] : []),
  ];
}

// ── render one variant ──────────────────────────────────────────────────────
async function renderVariant({ V, L, B, stageBufs, revealBuf, outFile, category, tag, music = null, mode }) {
  const dir = path.join(TMP, tag);
  fs.mkdirSync(dir, { recursive: true });

  // Each frame file -> the drawtext filters for the words on its Cabinet furniture.
  // They are looked up per beat below, so a beat only has to say which frame it uses.
  const frameTexts = new Map();
  const draw = async (buf, f, opts) => { frameTexts.set(f, await frame(V, L, buf, f, opts)); };

  // native = no baked text at all, so it gets the bare card: no tag, chip or hearts
  // (they would show as empty boxes with the words missing).
  const chip = !mode.native && category ? `${COPY.categoryPrefix}: ${category.toUpperCase()}` : null;
  const frames = [];
  for (let i = 0; i < stageBufs.length; i++) {
    const f = path.join(dir, `stage-${i}.png`);
    // Stage i is guess i+1, so 5 - i hearts are still full: the same count the game
    // shows while you look at that resolution.
    await draw(stageBufs[i], f, mode.native ? { hearts: null }
      : { res: `${RES_STEPS[i]}x${RES_STEPS[i]}`, chip, hearts: RES_STEPS.length - i });
    frames.push(f);
  }
  // Only render what this mode needs.
  let revealFile = null, endFile = null, ctaFile = null;
  if (mode.gif || mode.reveal) {
    revealFile = path.join(dir, "reveal.png");
    await draw(revealBuf, revealFile, mode.native ? { hearts: null } : { res: "FULL", hearts: null });
    endFile = path.join(dir, "end.png"); await endCardFrame(V, endFile);
  }
  if (!mode.gif && !mode.reveal && !mode.native) {
    // The CTA frame drops the chip: the two-line comment ask and its chevron need that space.
    const last = RES_STEPS.length - 1;
    ctaFile = path.join(dir, "cta.png");
    await draw(stageBufs[last], ctaFile, { res: `${RES_STEPS[last]}x${RES_STEPS[last]}`, hearts: 1, cta: true });
    if (mode.endCard) { endFile = path.join(dir, "end.png"); await endCardFrame(V, endFile); }
  }

  const beats = buildBeats({ frames, revealFile, endFile, ctaFile, B, L, V, category, mode });

  const inputs = [], filters = [];
  beats.forEach((b, i) => {
    inputs.push("-loop", "1", "-t", String(b.dur), "-framerate", String(mode.gif ? GIF.fps : VIDEO.fps), "-i", rel(b.file));
    const flash = b.flash ? [`fade=t=in:st=0:d=${b.flash}:color=0x${COLOUR.bg.replace("#", "").toUpperCase()}`] : [];
    filters.push(`[${i}:v]${[...(frameTexts.get(b.file) ?? []), ...b.texts, ...flash, "format=yuv420p", "setsar=1"].join(",")}[v${i}]`);
  });
  const concat = beats.map((_, i) => `[v${i}]`).join("") + `concat=n=${beats.length}:v=1:a=0[out]`;
  const total = beats.reduce((s, b) => s + b.dur, 0);

  if (mode.gif) {
    execFileSync(ffmpeg, [
      "-y", ...inputs, "-filter_complex",
      `${filters.join(";")};${concat};[out]scale=${GIF.scale}:${GIF.scale}:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=3[g]`,
      "-map", "[g]", "-loop", "0", rel(outFile),
    ], { cwd: HERE, stdio: ["ignore", "ignore", "pipe"] });
    return total;
  }

  // Audio: silent unless a track is baked in. Baked audio is loudnorm'd to platform
  // level (mean far below norm was a real reach problem).
  let audioFilter = "", audioMap = [];
  if (music) {
    inputs.push("-stream_loop", "-1", "-i", rel(music.path));
    const idx = beats.length, start = music.startAt || 0;
    const fadeAt = Math.max(0, total - MUSIC.fadeOut).toFixed(2);
    audioFilter =
      `;[${idx}:a]atrim=${start.toFixed(2)}:${(start + total).toFixed(2)},asetpts=PTS-STARTPTS,` +
      `afade=t=in:st=0:d=${MUSIC.fadeIn},afade=t=out:st=${fadeAt}:d=${MUSIC.fadeOut},${LOUDNORM}[a]`;
    audioMap = ["-map", "[a]", "-c:a", "aac", "-b:a", "160k", "-shortest"];
  }
  execFileSync(ffmpeg, [
    "-y", ...inputs, "-filter_complex", `${filters.join(";")};${concat}${audioFilter}`,
    "-map", "[out]", ...audioMap,
    "-c:v", "libx264", "-preset", "medium",
    "-b:v", ENCODE.bitrate, "-maxrate", ENCODE.maxrate, "-bufsize", ENCODE.bufsize,
    "-profile:v", ENCODE.profile, "-level", ENCODE.level,
    "-pix_fmt", "yuv420p", "-r", String(VIDEO.fps), "-vsync", "cfr",
    "-movflags", "+faststart", // first frame is the blockiest stage — the default cover can't spoil it
    rel(outFile),
  ], { cwd: HERE, stdio: ["ignore", "ignore", "pipe"] });
  return total;
}

// ── acceptance checks (run on every rendered mp4) ────────────────────────────
export async function frameStddev(outFile, seek) {
  const tmp = path.join(TMP, `probe-${Date.now()}.png`);
  ff([...seek, "-i", rel(outFile), "-frames:v", "1", "-y", rel(tmp)]);
  if (!fs.existsSync(tmp)) return 0;
  const st = await sharp(tmp).stats();
  fs.unlinkSync(tmp);
  return st.channels.slice(0, 3).reduce((a, c) => a + c.stdev, 0) / 3;
}
async function verify(outFile, { silent }) {
  const info = ff(["-i", rel(outFile)]);
  const fails = [];

  const res = info.match(/, (\d{3,4})x(\d{3,4})/);
  if (!res || res[1] !== "1080" || res[2] !== "1920") fails.push(`resolution ${res ? res[1] + "x" + res[2] : "?"} (want 1080x1920)`);
  if (!/Video: h264/.test(info)) fails.push("video codec not h264");
  const fps = parseFloat((info.match(/([\d.]+) fps/) || [])[1] || "0");
  if (Math.abs(fps - 30) > 1) fails.push(`fps ${fps} (want ~30)`);
  const dm = info.match(/Duration: (\d+):(\d+):([\d.]+)/);
  const dur = dm ? +dm[1] * 3600 + +dm[2] * 60 + +dm[3] : 0;
  if (dur < 10 || dur > 20) fails.push(`duration ${dur.toFixed(1)}s (want 10-20s)`);

  const hasAudio = /Audio:/.test(info);
  if (silent && hasAudio) fails.push("audio stream present but --silent");
  if (!silent) {
    if (!hasAudio) fails.push("no audio stream (music expected)");
    else {
      const vol = parseFloat((ff(["-i", rel(outFile), "-af", "volumedetect", "-f", "null", "-"]).match(/mean_volume:\s*(-?[\d.]+) dB/) || [])[1] || "-99");
      if (vol < -18) fails.push(`mean volume ${vol} dB (want >= -18)`);
    }
  }

  const f0 = await frameStddev(outFile, ["-ss", "0"]);
  if (f0 < 18) fails.push(`frame 0 near-blank (stddev ${f0.toFixed(1)}) — intro not killed`);
  const fLast = await frameStddev(outFile, ["-sseof", "-0.3"]);
  if (fLast < 18) fails.push(`final frame near-blank (stddev ${fLast.toFixed(1)}) — expected the held CTA frame or the site end card`);

  if (fails.length) throw new Error(`acceptance checks FAILED for ${path.basename(outFile)}:\n  - ${fails.join("\n  - ")}`);
  console.log(`  checks ok: 1080x1920 h264 ${fps}fps ${dur.toFixed(1)}s ${silent ? "silent" : "audio"} frame0=${f0.toFixed(0)} last=${fLast.toFixed(0)}`);
}

// ── input ───────────────────────────────────────────────────────────────────
function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--") ? process.argv[i + 1] : fallback;
}
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Wikimedia enforces its User-Agent policy: a generic agent hammering originals gets
// 429ed, and a whole week's batch is ~16 fetches back to back. Two things keep it happy
// — a UA naming the tool WITH a contact address, and backing off when asked rather than
// retrying immediately. Without this a batch fails on scattered days for no visible
// reason, which looks like a render bug and is not one.
const UA = "PicxleBot/1.0 (clip generator; picxlebypenrose@gmail.com)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function loadImage(src) {
  if (!/^https?:/.test(src)) return fs.readFileSync(src);
  let wait = 1000;
  for (let attempt = 1; attempt <= 5; attempt++) {
    const res = await fetch(src, { headers: { "User-Agent": UA } });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (res.status !== 429 && res.status !== 503) throw new Error(`could not fetch image: HTTP ${res.status}`);
    const retryAfter = Number(res.headers.get("retry-after")) * 1000;
    console.log(`  HTTP ${res.status} from the image host — retrying in ${Math.round((retryAfter > 0 ? retryAfter : wait) / 1000)}s (${attempt}/5)`);
    await sleep(retryAfter > 0 ? retryAfter : wait);
    wait *= 2;
  }
  throw new Error("could not fetch image: HTTP 429 after 5 attempts");
}
async function fetchPuzzle(date) {
  const envPath = path.join(HERE, "..", "..", ".env.local");
  if (!fs.existsSync(envPath)) throw new Error("no .env.local — pass --image/--answer by hand");
  const env = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  const get = (cols) => fetch(
    `${env.SUPABASE_URL}/rest/v1/puzzles?select=${cols}&puzzle_date=eq.${date}`,
    { headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } }
  ).then((r) => r.json());
  const cols = "puzzle_date,answer,category,image_src,license,attribution";
  // Ask for the theme column too. Until sql/2026-11-28-puzzle-theme.sql is run it doesn't
  // exist and Supabase answers with an error object instead of rows — so ask again
  // without it. theme === undefined then means "no column", which seasonOf() handles.
  let rows = await get(`${cols},theme`);
  if (!Array.isArray(rows)) rows = await get(cols);
  if (!rows?.length) throw new Error(`no puzzle for ${date}`);
  return rows[0];
}

/**
 * Which look a clip gets, by the same rule as the app: a puzzle tagged theme = 'christmas'
 * gets Snow day, anything else gets Cabinet. If the theme column isn't in the database
 * yet (theme undefined, not null), fall back to "every December puzzle", the rule
 * scripts/tag-christmas.mjs will tag by. --theme christmas|none beats both.
 */
export function seasonOf(theme, date, override = null) {
  if (override === "none" || override === "cabinet") return null;
  if (override === "christmas") return "christmas";
  if (theme !== undefined) return theme === "christmas" ? "christmas" : null;
  return /^\d{4}-12-/.test(date ?? "") ? "christmas" : null;
}
// One track per puzzle date: whole days since the epoch, mod the number of tracks that are
// actually on disk. Deterministic, so re-rendering a day reproduces its track; and since
// the day number goes up by one each day, a run of dates steps through every track before
// any repeats. Exported so makegauntlet.js can share the same rotation.
export function pickTrack(date) {
  const present = TRACKS.filter((t) => fs.existsSync(path.join(HERE, "music", t.file)));
  if (!present.length) throw new Error("--music auto: none of the TRACKS in config.js are in music/");
  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
  return present[((day % present.length) + present.length) % present.length];
}
const yesterday = () => { const d = new Date(); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };

// ── main ────────────────────────────────────────────────────────────────────
async function main() {
  let image = arg("image"), answer = arg("answer"), category = arg("category", "");
  let credit = arg("credit", ""), date = arg("date");
  const wantGif = process.argv.includes("--gif");
  const wantFast = process.argv.includes("--fast");
  const wantReveal = process.argv.includes("--reveal");
  const forceSilent = process.argv.includes("--silent");
  const variant = (arg("variant", "standard") || "standard").toLowerCase();
  if (!["standard", "native"].includes(variant)) { console.error(`--variant must be standard|native`); process.exit(1); }

  let theme; // undefined = unknown (no DB row, or no theme column yet)
  if (!image) {
    const p = await fetchPuzzle(arg("puzzle", yesterday()));
    theme = p.theme;
    image = p.image_src;
    answer = answer || p.answer;
    category = category || p.category || "";
    credit = credit || (p.license === "CC0" || p.license === "PD" ? "" : p.attribution);
    date = date || p.puzzle_date;
    console.log(`puzzle  ${p.puzzle_date}  ${p.answer} (${p.category}, ${p.license})`);
  }
  date = date || new Date().toISOString().slice(0, 10);
  const season = seasonOf(theme, date, arg("theme"));
  applySeason(season); // before ANY drawing: it swaps the palette every frame reads
  console.log(`look    ${season === "christmas" ? "Snow day" : "Cabinet"}${arg("theme") ? " (--theme)" : theme === undefined ? " (no theme column: December rule)" : " (puzzle theme)"}`);
  if (!image || !answer) {
    console.error(`usage: node makeclip.js [--puzzle YYYY-MM-DD] [--reveal] [--silent] [--variant native] [--music f.mp3] [--promo] [--gif] [--fast] [--theme christmas|none]`);
    process.exit(1);
  }

  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });

  let src = await loadImage(image);
  const isFlag = category.toLowerCase() === "flag";
  const meta = await sharp(src, { limitInputPixels: false }).metadata();
  if (Math.max(meta.width || 0, meta.height || 0) > 2400) {
    src = await sharp(src, { limitInputPixels: false })
      .resize(2400, 2400, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 92 }).toBuffer();
    console.log(`  capped source: ${meta.width}x${meta.height} -> fits 2400px`);
  }

  const renderSize = Math.max(LAYOUT.imageSize, GIF_LAYOUT.imageSize);
  let stages;
  if (wantFast) {
    stages = await Promise.all(RES_STEPS.map((r) => stageImage(src, r, renderSize)));
    console.log("pixelation: fast (sharp) — NOT identical to the game");
  } else {
    try { stages = await exactStageImages(src, renderSize, isFlag); console.log("pixelation: exact"); }
    catch (e) { console.log(`pixelation: fast fallback (${e.message.split("\n")[0]})`); stages = await Promise.all(RES_STEPS.map((r) => stageImage(src, r, renderSize))); }
  }
  const revealFull = await sharpImage(src, renderSize);
  const fit = (buf, size) => sharp(buf).resize(size, size, { kernel: "nearest" }).png().toBuffer();

  // --music: silent by default; --silent always wins.
  // `--music auto` (or a bare `--music`) rotates through TRACKS by puzzle date.
  let music = arg("music");
  if (process.argv.includes("--music") && (!music || music === "auto")) music = pickTrack(date).file;
  if (music && !forceSilent) {
    const found = [music, path.join(HERE, "music", music), path.join(HERE, music)].find((c) => fs.existsSync(c));
    if (!found) { console.error(`no such music file: ${music} (see music/README.md)`); process.exit(1); }
    music = { path: found, startAt: parseFloat(arg("music-start", "0")) || 0 };
  } else music = null;

  // Baking in a track WITHOUT crediting it is a licence breach, not a cosmetic slip: every
  // track in music/ is Kevin MacLeod / Incompetech and every one is CC-BY, which makes the
  // credit a CONDITION of use. --music-credit is easy to forget, and forgetting it failed
  // SILENTLY — the Music line just vanished from the caption and the clip shipped anyway.
  // Checked here, before rendering, so a mistake costs a second rather than a full render
  // (and never leaves an mp4 on disk with no caption beside it). --no-music-credit is the
  // deliberate opt-out for a track that genuinely requires none.
  // A track listed in TRACKS supplies its own credit, so the common case cannot forget it.
  const musicCredit = arg("music-credit", "")
    || (music ? TRACKS.find((t) => t.file === path.basename(music.path))?.credit : "") || "";
  if (music && !musicCredit && !process.argv.includes("--no-music-credit")) {
    console.error(`--music ${path.basename(music.path)} needs --music-credit "<track> by <artist>, <licence>".`);
    console.error(`  Every track in music/ is CC-BY: the credit is a licence condition, not a nicety.`);
    console.error(`  See music/README.md. Use --no-music-credit only if the track truly requires none.`);
    process.exit(1);
  }

  const native = variant === "native";
  const endCard = !native && !process.argv.includes("--no-end-card");
  const mode = { reveal: wantReveal, native, gif: false, endCard };
  // --suffix lets two renders of the same puzzle coexist (e.g. a silent TikTok cut
  // and a music-baked YT/IG/FB cut) instead of overwriting each other.
  const suffix = arg("suffix", "");
  const base = `${date}-${slug(answer)}${PROMO_MODE ? "-promo" : ""}-${variant}${suffix ? `-${slug(suffix)}` : ""}`;
  const outFile = path.join(OUT, `${base}.mp4`);
  const vStages = await Promise.all(stages.map((b) => fit(b, LAYOUT.imageSize)));
  const total = await renderVariant({
    V: VIDEO, L: LAYOUT, B: BEATS, tag: "v", category, outFile, music, mode,
    stageBufs: vStages, revealBuf: await fit(revealFull, LAYOUT.imageSize),
  });
  console.log(`video   ${outFile}`);
  console.log(`length  ${total.toFixed(1)}s  ${VIDEO.width}x${VIDEO.height}  ${variant}  ${wantReveal ? "reveal" : "no-reveal"}  ${music ? `music: ${path.basename(music.path)}` : "silent"}`);
  await verify(outFile, { silent: !music });

  if (wantGif) {
    const gifFile = path.join(OUT, `${base.replace(`-${variant}`, "")}.gif`);
    const gt = await renderVariant({
      V: GIF, L: GIF_LAYOUT, B: GIF_BEATS, tag: "g", category, outFile: gifFile,
      mode: { reveal: true, native, gif: true },
      stageBufs: await Promise.all(stages.map((b) => fit(b, GIF_LAYOUT.imageSize))),
      revealBuf: await fit(revealFull, GIF_LAYOUT.imageSize),
    });
    console.log(`gif     ${gifFile}  (${gt.toFixed(1)}s, ${GIF.scale}x${GIF.scale}, ${(fs.statSync(gifFile).size / 1048576).toFixed(1)}MB)`);
  }

  // ── caption (the answer is never named anywhere in the post) ──
  const pretty = answer.replace(/\b[a-z]/g, (c) => c.toUpperCase());
  // Line 1 asks for a SEND, not a comment. Sends (DM shares) are the strongest signal
  // for reaching NON-followers — comments barely move distribution — and only the first
  // ~125 chars survive before Instagram truncates to "... more", so the reach ask has to
  // win that slot. The comment ask still earns its place on line 2: it converts the
  // people who stayed.
  //
  // Line 2 must NOT promise a pinned answer. Buffer's free plan has no firstComment API,
  // so pinning is manual on every post across three channels and in practice does not
  // happen — a caption that promises one is just a lie the viewer catches. "No Googling"
  // does the same job honestly: it gives the comment a reason to exist and leaves the
  // answer where it belongs, in today's puzzle.
  //
  // The URL looks dead weight on Instagram, where caption links are not tappable. Keep
  // it: the same caption is posted to YouTube and Facebook, where it IS a live link.
  const daily = [
    `Send this to someone who'll get it faster than you 👀`, ``,
    `Name it in the comments — no Googling 👇`, ``,
    `A new Picxle every day — play today's at ${COPY.ctaUrl}`, ``,
    category ? `Category: ${category}` : ``,
  ];
  const caption = [
    ...(PROMO_MODE ? PROMO.caption(pretty, category) : daily),
    credit ? `Image: ${credit}` : ``,
    musicCredit ? `Music: ${musicCredit}` : ``,
    ``,
    PROMO_MODE ? `#picxle #puzzlegame #dailypuzzle #guessthepicture #brainteaser`
      : `#picxle #dailypuzzle #guessthepicture #${slug(category || "puzzle").replace(/-/g, "")} #puzzlegame`,
  ].filter((l) => l !== null).join("\n");
  fs.writeFileSync(path.join(OUT, `${base}.txt`), caption);
  console.log(`caption ${path.join(OUT, `${base}.txt`)}`);

  fs.rmSync(TMP, { recursive: true, force: true });
  if (!credit && !PROMO_MODE) console.log(`\nnote: no image credit (CC0/PD ok; CC-BY MUST be credited).`);
}

// Only run when invoked directly. Importing this file for its helpers must NOT render
// anything — without the guard, `import` alone kicks off a full render of yesterday's
// puzzle and overwrites out/ files as a side effect of asking for a function.
const invokedDirectly = process.argv[1]
  && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (invokedDirectly) main().catch((e) => { console.error(e.message); process.exit(1); });
