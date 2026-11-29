// COMPOSITION (server): "is today a Snow day?", for the root layout.
//
// The layout runs for every page, so asking Supabase on every page load would
// be wasteful. Instead the same puzzle repository the API uses is handed a
// fetch that Next.js CACHES for 10 minutes. The request URL contains today's
// date (puzzles?puzzle_date=eq.2026-12-01...), and Next keys its cache on the
// URL, so the cache is automatically per UTC day.
//
// The trade-off (owner's call, see CHRISTMAS_BRIEF.md milestone 3):
//   + At most one Supabase request per 10 minutes for this, however busy it gets,
//     and the pages stay pre-built (fast) instead of being rendered per visit.
//   - For up to ~10 minutes after midnight UTC the pre-built page can still
//     carry YESTERDAY's season. That is only the first paint: as soon as the
//     game (or home page) learns today's puzzle it calls paintSeason() and
//     corrects it. Worst case, a brief switch from Cabinet to Snow day at load.
//   - Tagging a puzzle in Supabase shows up within 10 minutes, not instantly.
import { supabasePuzzleRepository } from "@/src/adapters/supabase/puzzle-repository";
import { supabaseRest } from "@/src/adapters/supabase/rest";
import { utcDay } from "@/src/domain/dates";
import { seasonFor, type Season } from "@/src/domain/season";

/** Seconds. app/layout.tsx exports the same number as `revalidate`. */
export const SEASON_REVALIDATE = 600;

// supabaseRest always asks for cache: "no-store" (right for the game API,
// where a guess must never see a stale answer list). Here we drop that and
// ask Next to cache the response for SEASON_REVALIDATE seconds instead.
const cachedFetch: typeof fetch = (input, init = {}) => {
  const { cache: _ignored, ...rest } = init;
  return fetch(input, { ...rest, next: { revalidate: SEASON_REVALIDATE } });
};

const puzzles = supabasePuzzleRepository(supabaseRest(process.env, cachedFetch));

/** Today's season, or null. Never throws: if Supabase is down or the env vars
 *  are missing (e.g. during a build), the answer is just "normal Cabinet". */
export async function todaysSeason(now: Date = new Date()): Promise<Season | null> {
  try {
    return seasonFor(await puzzles.summaryByDate(utcDay(now)));
  } catch {
    return null;
  }
}
