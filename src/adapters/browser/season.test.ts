// @vitest-environment jsdom
// Snow day switching on <html>: the puzzle decides, unless a ?season= preview
// is in force, and the inline background always matches the result.
import { afterEach, describe, expect, it } from "vitest";
import { paintSeason, seasonPreview, SEASON_PREVIEW_KEY } from "./season";
import { backgroundFor, SEASON_BG, THEME_BG } from "./theme";

const root = () => document.documentElement;

afterEach(() => {
  sessionStorage.clear();
  delete root().dataset.season;
  delete root().dataset.theme;
});

describe("backgroundFor", () => {
  it("uses Snow day colours only during the season", () => {
    expect(backgroundFor(false, null)).toBe(THEME_BG.light);
    expect(backgroundFor(true, undefined)).toBe(THEME_BG.dark);
    expect(backgroundFor(false, "christmas")).toBe(SEASON_BG.christmas.light);
    expect(backgroundFor(true, "christmas")).toBe(SEASON_BG.christmas.dark);
    expect(backgroundFor(true, "halloween")).toBe(THEME_BG.dark); // unknown = Cabinet
  });
});

describe("paintSeason", () => {
  it("follows the puzzle when there's no preview", () => {
    root().dataset.theme = "dark";
    paintSeason("christmas");
    expect(root().dataset.season).toBe("christmas");
    expect(root().style.backgroundColor).toBe("rgb(13, 27, 46)"); // #0d1b2e
    paintSeason(null);
    expect(root().dataset.season).toBeUndefined();
    expect(root().style.backgroundColor).toBe("rgb(10, 15, 61)"); // #0a0f3d
  });

  it("lets ?season=christmas / none win over the puzzle", () => {
    sessionStorage.setItem(SEASON_PREVIEW_KEY, "christmas");
    expect(seasonPreview()).toBe("christmas");
    paintSeason(null);
    expect(root().dataset.season).toBe("christmas");

    sessionStorage.setItem(SEASON_PREVIEW_KEY, "none");
    expect(seasonPreview()).toBeNull();
    paintSeason("christmas");
    expect(root().dataset.season).toBeUndefined();
  });
});
