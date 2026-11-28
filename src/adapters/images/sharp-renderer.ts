// ADAPTER: ShareImageRenderer using the `sharp` image library (server only).
import sharp from "sharp";
import type { ShareImageRenderer } from "@/src/application/ports";
import { RES_STEPS } from "@/src/domain/rules";

const SIZE = 1200; // square, full-bleed link preview
const RES = RES_STEPS[0]; // the game's first stage (8)
const MASTER = 440; // the game draws every image onto a 440×440 square first
// Transparent pixels (flags) are flattened onto the puzzle card colour, the
// light theme's --ink2 (white), so the preview matches what players see.
// Must match CARD_BG in scripts/build-teasers.mjs.
const CARD_BG = { r: 0xff, g: 0xff, b: 0xff };
// Fallback tile when there's no image: the dark theme's navy --ink.
const BLANK_TILE = { r: 0x0a, g: 0x0f, b: 0x3d };

// Turn RES×RES RGB pixels into crisp SIZE×SIZE blocks — the server-side
// version of the canvas's imageSmoothingEnabled = false.
const upscale = async (raw: Uint8Array): Promise<Uint8Array> =>
  sharp(raw, { raw: { width: RES, height: RES, channels: 3 } })
    .resize(SIZE, SIZE, { kernel: "nearest" })
    .png()
    .toBuffer();

export const sharpShareRenderer: ShareImageRenderer = {
  fromTeaser: upscale,

  async fromImage(bytes, fit) {
    const master = await sharp(bytes)
      .resize(MASTER, MASTER, { fit, position: "centre", background: CARD_BG })
      .flatten({ background: CARD_BG })
      .toBuffer();
    const small = await sharp(master).resize(RES, RES, { fit: "fill" }).removeAlpha().raw().toBuffer();
    return upscale(small);
  },

  blank: () => sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: BLANK_TILE } }).png().toBuffer(),
};
