// Game feel: phone haptics (vibration) and optional 8-bit sound.
//
// The game screen calls feel("miss"), feel("win") and so on. This file decides
// what each moment feels like, and checks the player's two settings first.
//
// WHY THE SETTINGS LIVE IN localStorage (like the theme)
// They're a preference about THIS device ("my phone's on silent", "buzzing
// annoys me"), not about the player's account, so there's nothing to send to
// the server. localStorage is the browser's small permanent notebook for this
// site: it survives closing the app, needs no network, and can be read
// instantly when the game starts.
//   picxle-haptics  ON unless the player has switched it to "off"
//   picxle-sound    OFF unless the player has switched it to "on"
//
// HAPTICS: TWO ROUTES
// - In the installed Android app, Capacitor's Haptics plugin drives the
//   phone's proper vibration motor patterns (light tap, heavy thud, success).
// - On the website, navigator.vibrate() if the browser has it (Android
//   Chrome does; iPhones don't). Very short buzzes only.
// - Otherwise nothing happens. Every call is wrapped in try/catch: a buzz
//   that fails must never break the game.
import type { FeelCue } from "@/src/application/client-ports";
import { capacitor, isNativeApp } from "./capacitor";
import { playSound, unlockAudio } from "./sound";

const HAPTICS_KEY = "picxle-haptics";
const SOUND_KEY = "picxle-sound";

export function hapticsEnabled(): boolean {
  try { return localStorage.getItem(HAPTICS_KEY) !== "off"; } catch { return true; }
}
export function setHapticsEnabled(on: boolean): void {
  try { localStorage.setItem(HAPTICS_KEY, on ? "on" : "off"); } catch { /* private mode etc. */ }
}
export function soundEnabled(): boolean {
  try { return localStorage.getItem(SOUND_KEY) === "on"; } catch { return false; }
}
export function setSoundEnabled(on: boolean): void {
  try { localStorage.setItem(SOUND_KEY, on ? "on" : "off"); } catch { /* private mode etc. */ }
  if (on) unlockAudio(); // the switch itself is a tap, so sound can start now
}

export type HapticKind = "light" | "medium" | "heavy" | "success";

/** What each game moment feels like in the hand. */
export const CUE_HAPTIC: Record<FeelCue, HapticKind | null> = {
  submit: "light",
  skip: "light",
  miss: "medium",
  win: "success",
  loss: "heavy",
  sharpen: null, // the miss already buzzed; a second one would be noise
};

// The website fallback, in milliseconds of buzz (and pause, for patterns).
export const VIBRATE_PATTERN: Record<HapticKind, number | number[]> = {
  light: 8,
  medium: 18,
  heavy: 35,
  success: [10, 60, 18],
};

// The shape of the native Haptics plugin's methods that we use.
interface HapticsPlugin {
  impact(o: { style: "LIGHT" | "MEDIUM" | "HEAVY" }): Promise<void>;
  notification(o: { type: "SUCCESS" | "WARNING" | "ERROR" }): Promise<void>;
}
let nativePlugin: Promise<HapticsPlugin | null> | null = null;

/** The native plugin, if this is the app AND the plugin is installed in it. */
function nativeHaptics(): Promise<HapticsPlugin | null> {
  nativePlugin ??= (async () => {
    if (!isNativeApp() || !capacitor()?.isPluginAvailable?.("Haptics")) return null;
    // registerPlugin (from @capacitor/core, already used by the app) returns
    // a handle that forwards calls to the native plugin called "Haptics".
    // Loaded on demand, so the website never downloads it.
    const { registerPlugin } = await import("@capacitor/core");
    return registerPlugin<HapticsPlugin>("Haptics");
  })().catch(() => null);
  return nativePlugin;
}

/** Buzz the phone. Does nothing where that isn't possible. */
export async function haptic(kind: HapticKind): Promise<void> {
  try {
    const native = await nativeHaptics();
    if (native) {
      if (kind === "success") await native.notification({ type: "SUCCESS" });
      else await native.impact({ style: kind === "light" ? "LIGHT" : kind === "medium" ? "MEDIUM" : "HEAVY" });
      return;
    }
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(VIBRATE_PATTERN[kind]);
    }
  } catch {
    /* never break the game over a buzz */
  }
}

/** Can this device buzz at all? (Decides whether to show the switch.) */
export function hapticsSupported(): boolean {
  try {
    return isNativeApp() || (typeof navigator !== "undefined" && typeof navigator.vibrate === "function");
  } catch {
    return false;
  }
}

/** The GameDeps.feel adapter: one game moment → buzz and/or sound. */
export function feel(cue: FeelCue): void {
  const kind = CUE_HAPTIC[cue];
  if (kind && hapticsEnabled()) void haptic(kind);
  if (soundEnabled()) {
    // Submits and skips come straight from a tap, the moment browsers allow
    // sound to start. Later cues (miss, win…) reuse the engine started here.
    if (cue === "submit" || cue === "skip") unlockAudio();
    playSound(cue);
  }
}
