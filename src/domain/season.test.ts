import { describe, expect, it } from "vitest";
import { seasonFor, seasonOverride, twelveDaysOfChristmas } from "./season";

describe("seasonFor", () => {
  it("switches on for a christmas puzzle", () => {
    expect(seasonFor({ theme: "christmas" })).toBe("christmas");
  });
  it("is null for an untagged puzzle, no puzzle, or a theme this build doesn't know", () => {
    expect(seasonFor({ theme: null })).toBeNull();
    expect(seasonFor(null)).toBeNull();
    expect(seasonFor(undefined)).toBeNull();
    expect(seasonFor({ theme: "halloween" })).toBeNull();
    expect(seasonFor({ theme: "" })).toBeNull();
  });
});

describe("seasonOverride", () => {
  it("forces on, forces off, or leaves alone", () => {
    expect(seasonOverride("christmas")).toBe("christmas");
    expect(seasonOverride("none")).toBeNull();
    expect(seasonOverride(null)).toBeUndefined();
    expect(seasonOverride("banana")).toBeUndefined();
  });
});

describe("twelveDaysOfChristmas", () => {
  it("counts 14 Dec as Day 1 and Christmas Day as Day 12", () => {
    expect(twelveDaysOfChristmas("2026-12-14")).toBe(1);
    expect(twelveDaysOfChristmas("2026-12-20")).toBe(7);
    expect(twelveDaysOfChristmas("2026-12-25")).toBe(12);
  });
  it("is null either side of the countdown and outside December", () => {
    expect(twelveDaysOfChristmas("2026-12-13")).toBeNull();
    expect(twelveDaysOfChristmas("2026-12-26")).toBeNull();
    expect(twelveDaysOfChristmas("2026-11-20")).toBeNull();
    expect(twelveDaysOfChristmas("2027-01-14")).toBeNull();
  });
});
