// 8-bit sound effects, made on the fly with the Web Audio API.
//
// There are no audio files: each sound is a "square wave" oscillator (the
// buzzy tone of old game consoles) switched on and off at set pitches. So
// there's nothing to license, nothing to download, and it works offline.
//
// Browsers won't play sound until the player has tapped something on the page
// (so websites can't blare at you). That's why the AudioContext, the browser's
// sound engine, is only created by unlockAudio(), which we call from a tap.
// Any sound requested before that is silently skipped.
import type { FeelCue } from "@/src/application/client-ports";

type Ctx = AudioContext;
let ctx: Ctx | null = null;
// Sounds queue up instead of overlapping: a miss "bonk" then the sharpen chirp.
let busyUntil = 0;

const GAIN = 0.045; // square waves are loud; keep it quiet and polite

/** Create (or wake) the sound engine. Call it from inside a tap/click. */
export function unlockAudio(): void {
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
    }
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    ctx = null; // sound must never break the game
  }
}

/** One note. `to` slides the pitch (a chirp or a fall). Times in seconds. */
function note(c: Ctx, at: number, dur: number, from: number, to = from): void {
  const osc = c.createOscillator();
  const vol = c.createGain();
  osc.type = "square";
  osc.frequency.setValueAtTime(from, at);
  if (to !== from) osc.frequency.linearRampToValueAtTime(to, at + dur);
  // A tiny fade in and out stops the "click" a sound makes when cut sharply.
  vol.gain.setValueAtTime(0, at);
  vol.gain.linearRampToValueAtTime(GAIN, at + 0.005);
  vol.gain.setValueAtTime(GAIN, at + dur - 0.02);
  vol.gain.linearRampToValueAtTime(0, at + dur);
  osc.connect(vol).connect(c.destination);
  osc.start(at);
  osc.stop(at + dur + 0.01);
}

// Each sound as a list of [start offset, length, pitch from, pitch to] in seconds/Hz.
type Note = [number, number, number, number?];
export const SOUNDS: Record<FeelCue, Note[]> = {
  submit:  [[0, 0.04, 880]],                         // short blip
  skip:    [[0, 0.04, 660]],                         // a lower blip
  miss:    [[0, 0.07, 220], [0.08, 0.09, 165]],      // low two-note "bonk"
  sharpen: [[0, 0.06, 660, 990]],                    // tiny rising chirp
  win:     [[0, 0.07, 523], [0.08, 0.07, 659], [0.16, 0.07, 784], [0.24, 0.14, 1047]], // C E G C arpeggio
  loss:    [[0, 0.32, 440, 196]],                    // short falling tone
};

/** Play a cue's sound, if the sound engine has been unlocked. */
export function playSound(cue: FeelCue): void {
  const c = ctx;
  // "suspended" is fine: right after unlockAudio() the engine is still waking
  // up, and notes booked now play the moment it's running.
  if (!c || c.state === "closed") return;
  try {
    const notes = SOUNDS[cue];
    const start = Math.max(c.currentTime + 0.005, busyUntil);
    let end = start;
    for (const [off, dur, from, to] of notes) {
      note(c, start + off, dur, from, to);
      end = Math.max(end, start + off + dur);
    }
    busyUntil = end;
  } catch {
    /* never break the game over a sound */
  }
}
