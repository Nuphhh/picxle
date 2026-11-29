// Seasonal look (Snow day) in the browser: puts data-season on <html>.
//
// Who sets it, in order:
//   1. The server renders <html data-season="christmas"> when TODAY's puzzle is
//      tagged christmas (app/layout.tsx), so the first frame is already right.
//   2. The pre-paint script in app/layout.tsx applies the ?season= preview.
//   3. paintSeason() below, whenever a page knows which puzzle it is showing
//      (the game's activatePuzzle, the home page's today lookup). That fixes the
//      server's answer if it's a few minutes stale, and covers yesterday's puzzle.
//
// The CSS (app/globals.css) does the rest: [data-season="christmas"] swaps the
// colour tokens and shows the snow.
import { seasonOverride, type Season } from "@/src/domain/season";
import { backgroundFor } from "./theme";

/** sessionStorage, not localStorage: a preview lasts until the tab closes, so
 *  the owner can't leave the live app stuck in Christmas by accident. The
 *  pre-paint script in app/layout.tsx uses the same key. */
export const SEASON_PREVIEW_KEY = "picxle-season-preview";

/** The ?season= preview in force: a season, null for "forced off", or
 *  undefined for "no preview, follow the puzzle". */
export function seasonPreview(): Season | null | undefined {
  try {
    return seasonOverride(sessionStorage.getItem(SEASON_PREVIEW_KEY));
  } catch {
    return undefined; // storage blocked: no preview
  }
}

/** Switch <html> to `season` (null = normal Cabinet), unless a preview says
 *  otherwise. Also repaints the inline background the pre-paint script set,
 *  which would otherwise stay the colour the page loaded in. */
export function paintSeason(season: Season | null): void {
  try {
    const preview = seasonPreview();
    const s = preview === undefined ? season : preview;
    const root = document.documentElement;
    if (s) root.dataset.season = s;
    else delete root.dataset.season;
    root.style.backgroundColor = backgroundFor(root.dataset.theme === "dark", s);
  } catch {}
}
