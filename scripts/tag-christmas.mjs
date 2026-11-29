// Tags the festive puzzles with theme = 'christmas', which switches on the
// "Snow day" look on the days they are played (see CHRISTMAS_BRIEF.md).
//
// Which rows count as festive (owner's decision, 2026-11-29: "keep the Christmas
// theme for all of December"):
//   DECEMBER    EVERY puzzle dated in December gets tagged, festive subject or not,
//               so the whole month looks like Christmas. Within that, the table
//               labels the pinned warm-ups and the 12 Days countdown (from
//               Images/GPT Gens/christmas-batch.json) so they are easy to spot.
//   ASK         pinned festive puzzles OUTSIDE December (Fireworks on New Year's
//               Day, Snowman on 6 Jan). Only tagged if named with --also.
//
// Usage (from picxle-app/), AFTER running sql/2026-11-28-puzzle-theme.sql:
//   node scripts/tag-christmas.mjs                              dry run: prints the table
//   node scripts/tag-christmas.mjs --commit                     tags the CONFIRMED rows
//   node scripts/tag-christmas.mjs --also fireworks,snowman     ...plus these answers
//
// Safe to re-run: setting a tag that is already set changes nothing.
import fs from "node:fs";
import path from "node:path";

const COMMIT = process.argv.includes("--commit");
const alsoArg = process.argv[process.argv.indexOf("--also") + 1];
const ALSO = new Set(process.argv.includes("--also") && alsoArg && !alsoArg.startsWith("--")
  ? alsoArg.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : []);
const THEME = "christmas";

// Same .env.local reading as apply-christmas-batch.mjs.
const env = {};
for (const l of fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
const SB = env.SUPABASE_URL, KEY = env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

const batch = JSON.parse(fs.readFileSync(path.join(process.cwd(), "..", "Images", "GPT Gens", "christmas-batch.json"), "utf8"));
const pinned = batch.puzzles.filter((p) => p.pin);

// ── 1. Read what's live. If the theme column isn't there yet, the dry run still
//       works (it just can't show current tags), but --commit refuses. ──
async function getRows(cols) {
  const r = await fetch(`${SB}/rest/v1/puzzles?select=${cols}&order=puzzle_date`, { headers: H });
  return { ok: r.ok, body: await r.json() };
}
let { ok: hasTheme, body: rows } = await getRows("id,puzzle_date,puzzle_number,answer,theme");
if (!hasTheme) {
  ({ body: rows } = await getRows("id,puzzle_date,puzzle_number,answer"));
  if (!Array.isArray(rows)) { console.error("could not read puzzles:", rows); process.exit(1); }
}
const byAnswer = new Map(rows.map((r) => [r.answer.toLowerCase(), r]));

// ── 2. Decide each row ──
const pinOf = new Map(pinned.map((p) => [p.answer.toLowerCase(), p]));
const missing = pinned.filter((p) => !byAnswer.has(p.answer.toLowerCase())).map((p) => p.answer);
const plan = []; // { row, why, tag }
for (const row of rows) {
  const pin = pinOf.get(row.answer.toLowerCase());
  const december = row.puzzle_date.slice(5, 7) === "12";
  if (!december && !pin) continue;
  if (pin && pin.pin !== row.puzzle_date) console.log(`  note: ${row.answer} is pinned to ${pin.pin} but live on ${row.puzzle_date}`);
  const why = pin?.twelveDays ? `Day ${pin.twelveDays} of 12`
    : pin && december ? "festive warm-up"
    : december ? "December"
    : "ASK: festive, outside December";
  plan.push({ row, why, tag: december || ALSO.has(row.answer.toLowerCase()) });
}
// --also can name any answer, festive-looking or not.
for (const a of ALSO) {
  const row = byAnswer.get(a);
  if (!row) { console.log(`  --also: no live puzzle answered "${a}"`); continue; }
  if (!plan.some((p) => p.row.id === row.id)) plan.push({ row, why: "--also", tag: true });
}
plan.sort((a, b) => a.row.puzzle_date.localeCompare(b.row.puzzle_date));

// ── 3. Print the table ──
console.log(`\n  date        #     answer                 tag?  why${hasTheme ? "                            now" : ""}`);
for (const { row, why, tag } of plan) {
  console.log(`  ${row.puzzle_date}  ${String(row.puzzle_number).padEnd(5)} ${row.answer.padEnd(22)} ${(tag ? "YES" : "no").padEnd(5)} ${why.padEnd(30)}${hasTheme ? ` ${row.theme ?? "-"}` : ""}`);
}
if (missing.length) console.log(`\n  pinned in the batch but NOT live: ${missing.join(", ")}`);
const toTag = plan.filter((p) => p.tag);
// Rows tagged on an earlier run that this run would not tag: reported, not untagged,
// because removing a tag should be a deliberate choice too.
const stray = hasTheme ? rows.filter((r) => r.theme === THEME && !toTag.some((p) => p.row.id === r.id)) : [];
if (stray.length) console.log(`\n  already tagged but not in this run (left as they are): ${stray.map((r) => `${r.puzzle_date} ${r.answer}`).join(", ")}`);
console.log(`\n${toTag.length} rows to tag '${THEME}'.`);
if (!hasTheme) console.log("The theme column does not exist yet: run sql/2026-11-28-puzzle-theme.sql in the Supabase SQL editor first.");

if (!COMMIT) { console.log("(dry run — nothing written; re-run with --commit)"); process.exit(0); }
if (!hasTheme) { console.error("refusing to --commit without the theme column"); process.exit(1); }

// ── 4. Write: one PATCH for all the ids (PostgREST's in.() filter) ──
const ids = toTag.map((p) => p.row.id).join(",");
const r = await fetch(`${SB}/rest/v1/puzzles?id=in.(${ids})`, {
  method: "PATCH", headers: { ...H, Prefer: "return=representation" }, body: JSON.stringify({ theme: THEME }),
});
if (!r.ok) { console.error(`${r.status} ${await r.text()}`); process.exit(1); }
console.log(`tagged ${(await r.json()).length} rows '${THEME}'.`);
