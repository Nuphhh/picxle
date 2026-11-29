// Seasonal looks ("Snow day" at Christmas). Pure functions: no browser, no
// database, so they're easy to test and safe to use on both server and client.
import type { IsoDay } from "./dates.ts";

/** The seasons the CSS knows how to draw. Add a name here and in globals.css. */
export type Season = "christmas";
const SEASONS: readonly Season[] = ["christmas"];

/** Turns a puzzle's `theme` column into a season the page can switch to.
 *  Anything unknown (a typo, a season this build doesn't have yet) is null,
 *  which means "normal Cabinet look": an odd value can never break the page. */
export function seasonFor(summary: { theme: string | null } | null | undefined): Season | null {
  const t = summary?.theme;
  return t && (SEASONS as readonly string[]).includes(t) ? (t as Season) : null;
}

/** The ?season= preview switch: "christmas" forces it on, "none" forces it off,
 *  anything else (or nothing) returns undefined, meaning "no override". */
export function seasonOverride(param: string | null | undefined): Season | null | undefined {
  if (param === "none") return null;
  return param && (SEASONS as readonly string[]).includes(param) ? (param as Season) : undefined;
}

/** Day 1-12 of the countdown for 14-25 December (14 Dec = Day 1, Christmas
 *  Day = Day 12), or null on any other date. Works on the date text alone,
 *  so time zones can't shift it. */
export function twelveDaysOfChristmas(day: IsoDay): number | null {
  const m = /^\d{4}-12-(\d{2})$/.exec(day);
  if (!m) return null;
  const d = Number(m[1]);
  return d >= 14 && d <= 25 ? d - 13 : null;
}
