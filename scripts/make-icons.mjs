// Build every Picxle icon image in the "Cabinet" colours from two masks.
//
//   node scripts/make-icons.mjs
//   npx capacitor-assets generate --android --iconBackgroundColor "#0a0f3d" --iconBackgroundColorDark "#0a0f3d"
//
// The second command turns assets/icon-*.png into the launcher icons at every
// Android screen density (mipmap-*). Then `npm run cap:sync` and a new build.
//
// HOW IT WORKS
// The pixel X shape lives in two greyscale masks (white = shape, black = empty),
// traced once from the original launcher art:
//   assets/icon-mask-x.png       the X itself
//   assets/icon-mask-accent.png  the square at the tip of the top-right arm
// Keeping the SHAPE separate from the COLOURS means a palette change is a
// one-line edit here, not a redraw. Each output is painted in layers, back to
// front, exactly like the logo in the app:
//   1. background (or transparent)
//   2. hard shadow = the whole shape, nudged down-right by one art pixel
//   3. the X face
//   4. the accent square
//
// OUTPUTS
//   assets/icon-foreground.png   launcher foreground (transparent)
//   assets/icon-background.png   launcher background (solid navy)
//   assets/icon-only.png         both together (legacy, non-adaptive icons)
//   android/.../drawable-nodpi/splash_icon.png        light splash: cobalt X, yellow shadow
//   android/.../drawable-night-nodpi/splash_icon.png  dark splash: yellow X, cobalt shadow
// The splash backgrounds themselves are colours in res/values(-night)/colors.xml.
import fs from "node:fs";
import sharp from "sharp";

// The app's theme tokens (app/globals.css). Light = the light-theme logo
// (--logo on --logo-shadow), dark = the dark-theme logo.
const DARK  = { bg: "#0a0f3d", face: "#ffd23f", shadow: "#3446e0", accent: "#ff5a6e" };
const LIGHT = { bg: "#e8ebff", face: "#2233c4", shadow: "#ffd23f", accent: "#d62f4c" };

const RES = "./android/app/src/main/res";
const SIZE = 1254;    // the masks' size in px
const BLOCK = 55;     // one "pixel" of the pixel-art X, in px; the shadow offset

// Android 12+ crops the splash icon to a circle 2/3 of the image wide, which
// would cut off the X's corners at full size, so the splash art is scaled down.
const SPLASH_SCALE = 0.66;

async function loadMask(file) {
  const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== SIZE || info.height !== SIZE) throw new Error(`${file} must be ${SIZE}x${SIZE}`);
  return data; // one byte per pixel, 0..255
}
const X = await loadMask("./assets/icon-mask-x.png");
const ACCENT = await loadMask("./assets/icon-mask-accent.png");

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Paint the icon in `colours`. bg: false leaves the background transparent.
 *  `scale` shrinks the art around the centre (for the splash). */
async function paint(colours, { bg = true, scale = 1 } = {}) {
  const out = Buffer.alloc(SIZE * SIZE * 4);
  const B = rgb(colours.bg), F = rgb(colours.face), S = rgb(colours.shadow), A = rgb(colours.accent);
  // The shadow sticks out down-right, so shift everything up-left by half of
  // it: the X plus its shadow then sits visually centred.
  const nudge = BLOCK / 2;
  const c = SIZE / 2;
  // Mask coverage (0..1) at output pixel (x, y), undoing the scale and nudge.
  const at = (mask, x, y) => {
    const mx = Math.round((x - c) / scale + c + nudge);
    const my = Math.round((y - c) / scale + c + nudge);
    if (mx < 0 || my < 0 || mx >= SIZE || my >= SIZE) return 0;
    return mask[my * SIZE + mx] / 255;
  };
  const off = BLOCK * scale;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let col = bg ? [...B] : [0, 0, 0];
      let alpha = bg ? 1 : 0;
      // "Source over" blending: lay colour `k` of the way over what's there.
      const over = (paintRgb, k) => {
        if (k <= 0) return;
        const a = k + alpha * (1 - k);
        col = col.map((v, i) => (paintRgb[i] * k + v * alpha * (1 - k)) / a);
        alpha = a;
      };
      over(S, Math.max(at(X, x - off, y - off), at(ACCENT, x - off, y - off)));
      over(F, at(X, x, y));
      over(A, at(ACCENT, x, y));
      const i = (y * SIZE + x) * 4;
      out[i] = Math.round(col[0]); out[i + 1] = Math.round(col[1]); out[i + 2] = Math.round(col[2]);
      out[i + 3] = Math.round(alpha * 255);
    }
  }
  return sharp(out, { raw: { width: SIZE, height: SIZE, channels: 4 } }).png();
}

async function write(img, file) {
  fs.mkdirSync(file.slice(0, file.lastIndexOf("/")), { recursive: true });
  await img.toFile(file);
  console.log("wrote", file);
}

await write(await paint(DARK, { bg: false }), "./assets/icon-foreground.png");
await write(await paint(DARK), "./assets/icon-only.png");
await write(sharp({ create: { width: 1024, height: 1024, channels: 3, background: DARK.bg } }).png(), "./assets/icon-background.png");
await write(await paint(LIGHT, { bg: false, scale: SPLASH_SCALE }), `${RES}/drawable-nodpi/splash_icon.png`);
await write(await paint(DARK, { bg: false, scale: SPLASH_SCALE }), `${RES}/drawable-night-nodpi/splash_icon.png`);
