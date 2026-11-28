// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CUE_HAPTIC, VIBRATE_PATTERN, feel, haptic, hapticsEnabled, setHapticsEnabled, setSoundEnabled, soundEnabled } from "./feel";

describe("feel settings", () => {
  beforeEach(() => localStorage.clear());

  it("vibration is ON and sound is OFF until the player changes them", () => {
    expect(hapticsEnabled()).toBe(true);
    expect(soundEnabled()).toBe(false);
  });

  it("remembers the player's choice in localStorage", () => {
    setHapticsEnabled(false);
    setSoundEnabled(true);
    expect(localStorage.getItem("picxle-haptics")).toBe("off");
    expect(localStorage.getItem("picxle-sound")).toBe("on");
    expect(hapticsEnabled()).toBe(false);
    expect(soundEnabled()).toBe(true);
  });
});

describe("haptics on the website", () => {
  const vibrate = vi.fn();
  beforeEach(() => {
    localStorage.clear();
    vibrate.mockClear();
    Object.defineProperty(navigator, "vibrate", { value: vibrate, configurable: true });
  });
  afterEach(() => {
    // @ts-expect-error: removing the stub again
    delete navigator.vibrate;
  });

  it("maps each moment to the right buzz", () => {
    expect(CUE_HAPTIC).toEqual({ submit: "light", skip: "light", miss: "medium", win: "success", loss: "heavy", sharpen: null });
  });

  it("uses navigator.vibrate with short patterns", async () => {
    await haptic("medium");
    expect(vibrate).toHaveBeenCalledWith(VIBRATE_PATTERN.medium);
    const total = (p: number | number[]) => (Array.isArray(p) ? p.reduce((a, b) => a + b, 0) : p);
    for (const p of Object.values(VIBRATE_PATTERN)) expect(total(p)).toBeLessThanOrEqual(100);
  });

  it("does nothing when the player has switched vibration off", async () => {
    setHapticsEnabled(false);
    feel("miss");
    await Promise.resolve();
    await Promise.resolve();
    expect(vibrate).not.toHaveBeenCalled();
  });

  it("never throws, even if the browser's vibrate does", async () => {
    vibrate.mockImplementation(() => { throw new Error("nope"); });
    await expect(haptic("heavy")).resolves.toBeUndefined();
    expect(() => feel("win")).not.toThrow();
  });
});
