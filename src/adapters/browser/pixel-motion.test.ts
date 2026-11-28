import { describe, expect, it } from "vitest";
import { FULL_RES } from "@/src/domain/rules";
import { RETUNE_BANDS, RETUNE_MS, REVEAL_STEP_MS, bandsShown, revealDuration, revealSteps } from "./pixel-motion";

describe("bandsShown (the re-tune's top-to-bottom bands)", () => {
  it("shows the first band straight away and all of them by the end", () => {
    expect(bandsShown(-5)).toBe(0);
    expect(bandsShown(0)).toBe(1);
    expect(bandsShown(RETUNE_MS - 1)).toBe(RETUNE_BANDS);
    expect(bandsShown(RETUNE_MS * 3)).toBe(RETUNE_BANDS);
  });

  it("only ever adds whole bands, one at a time", () => {
    let last = 0;
    for (let t = 0; t < RETUNE_MS; t += 4) {
      const n = bandsShown(t);
      expect(Number.isInteger(n)).toBe(true);
      expect(n - last).toBeGreaterThanOrEqual(0);
      expect(n - last).toBeLessThanOrEqual(1);
      last = n;
    }
  });

  it("uses 6–8 bands over about 180ms, as the brief asks", () => {
    expect(RETUNE_BANDS).toBeGreaterThanOrEqual(6);
    expect(RETUNE_BANDS).toBeLessThanOrEqual(8);
    expect(RETUNE_MS).toBe(180);
  });
});

describe("revealSteps (the end-of-game race)", () => {
  it("runs through every sharper step, then the full picture", () => {
    expect(revealSteps(8)).toEqual([12, 19, 29, 45, FULL_RES]);
    expect(revealSteps(19)).toEqual([29, 45, FULL_RES]);
    expect(revealSteps(45)).toEqual([FULL_RES]);
  });

  it("never takes longer than ~550ms, even from the blockiest start", () => {
    expect(REVEAL_STEP_MS).toBeGreaterThanOrEqual(80);
    expect(REVEAL_STEP_MS).toBeLessThanOrEqual(100);
    expect(revealDuration(8)).toBeLessThanOrEqual(550);
    expect(revealDuration(45)).toBe(0); // last guess: straight to full
  });
});
