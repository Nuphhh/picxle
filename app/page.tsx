"use client";

import Link from "next/link";
import { useState, useEffect } from "react";
import { track, getPlatform } from "@/src/adapters/browser/analytics";
import DailyReminder from "@/components/DailyReminder";
import { getThemeMode, nextThemeMode, applyThemeMode, themeLabel, type ThemeMode } from "@/src/adapters/browser/theme";
import { Hearts, Logo, PixelImage, ThemeIcon, TwelveDaysChip, useMasterImage } from "@/components/cabinet";
import { browserGameDeps } from "@/src/composition/browser";
import { paintSeason } from "@/src/adapters/browser/season";
import { seasonFor } from "@/src/domain/season";
import type { PuzzleSummary } from "@/src/domain/puzzle";
import { MAX_GUESSES, RES_STEPS, FULL_RES } from "@/src/domain/rules";

const PLAY_URL = "https://play.google.com/store/apps/details?id=com.penrose.picxle";

// The demo picture. It MUST be a puzzle that has already been played: showing
// today's image here, especially the sharp thumbnails, would give away the
// answer. The scarlet macaw ran on 2026-11-16 and is CC0 (see /credits).
const DEMO_SRC = "/puzzles/scarlet-macaw.jpg";

// Thumbnail sharpness: the first four guess steps, then the full picture.
// Taken from the game's own rules so the demo always matches the real thing.
const THUMB_STEPS = [...RES_STEPS.slice(0, 4), FULL_RES];

// Theme colours are CSS custom properties (globals.css) driven by data-theme
// on <html>. Every value here is a var() reference, so the markup is
// theme-agnostic — the correct theme paints on the first frame, no flash.
const C = {
  ink:      "var(--ink)",
  ink2:     "var(--ink2)",
  cream:    "var(--cream)",
  creamDim: "var(--creamDim)",
  amber:    "var(--blue)",
  green:    "var(--green)",
  line:     "var(--line)",
  shadow:   "var(--shadow)",
};

// "Sat 28 Nov". The puzzle changes at midnight UTC, so the date is the UTC
// date too: it always names the puzzle you'd get by tapping Play.
const formatDay = (d: Date) =>
  d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export default function LandingPage() {
  // The pre-paint script in the root layout already applied the correct theme.
  // We mirror that into state here only so the toggle button reflects it.
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  useEffect(() => {
    setThemeMode(getThemeMode());
    const onChange = () => setThemeMode(getThemeMode());
    window.addEventListener("picxle-themechange", onChange);
    return () => window.removeEventListener("picxle-themechange", onChange);
  }, []);

  // The Android app IS this site in a native shell, so a "get it on Google Play"
  // prompt would be telling people to install what they are already using. Show
  // it on the web only. Resolved after mount because getPlatform() reads window.
  const [isWeb, setIsWeb] = useState(false);
  useEffect(() => setIsWeb(getPlatform() === "web"), []);

  // Filled in after mount, not during render: this page is pre-built once on
  // the server, so a date computed then would be the BUILD date, and would
  // also disagree with the browser's (a React "hydration mismatch").
  const [today, setToday] = useState("");
  useEffect(() => setToday(formatDay(new Date())), []);

  // Today's puzzle summary: id, date, category and theme. No image and no
  // answer, so it gives nothing away. Used for Snow day: the server already
  // set the season for the first paint, but its answer can be up to 10
  // minutes old (see src/composition/season.ts), so this corrects it, and it
  // drives the "Day N of 12" chip. Offline or no puzzle: just stays as is.
  const [summary, setSummary] = useState<PuzzleSummary | null>(null);
  useEffect(() => {
    let cancelled = false;
    browserGameDeps.api.todayPuzzle()
      .then((s) => {
        if (cancelled || !s) return;
        setSummary(s);
        paintSeason(seasonFor(s));
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const master = useMasterImage(DEMO_SRC);

  const cycleTheme = () => {
    const next = nextThemeMode(themeMode);
    applyThemeMode(next);
    setThemeMode(next);
  };

  return (
    <div className="page-root" style={{
      background: C.ink,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      padding: "16px 20px var(--lp-pad-bottom)",
      fontFamily: "var(--font-body), sans-serif",
      color: C.cream,
    }}>
      <style>{`
        @keyframes fadeUp {
          from { opacity: 0; transform: translateY(10px) }
          to   { opacity: 1; transform: translateY(0) }
        }
        /* Fill mode "backwards" (not "both"): hold the hidden "from" frame
           during the stagger delay, then let go once the animation ends.
           "both" kept holding the final transform forever, and an animation
           beats any normal CSS rule, so the Play button (which is also
           .lp-in) could never move down when pressed. */
        .lp-in { animation: fadeUp .35s ease backwards; }
        @media (prefers-reduced-motion: reduce) { .lp-in { animation: none; } }

        /* Sizes and gaps that shrink on short screens. Inline styles can't hold
           a media query, so the elements below read these variables instead of
           fixed numbers, and the @media block swaps in smaller values. */
        .page-root {
          --lp-logo: 58px; --lp-demo: 184px; --lp-pad-bottom: 36px;
          --lp-gap-s: 14px; --lp-gap-m: 22px; --lp-gap-l: 26px; --lp-nav-mt: 30px; --lp-cta-py: 15px;
        }
        /* Phones around 640px tall (e.g. 360×640) scrolled ~110px before. */
        @media (max-height: 700px) {
          .page-root {
            --lp-logo: 44px; --lp-demo: 128px; --lp-pad-bottom: 20px;
            --lp-gap-s: 10px; --lp-gap-m: 15px; --lp-gap-l: 17px; --lp-nav-mt: 20px; --lp-cta-py: 12px;
          }
        }
        /* Very small phones (320×568). */
        @media (max-height: 600px) {
          .page-root { --lp-logo: 38px; --lp-demo: 104px; --lp-gap-m: 12px; --lp-gap-l: 13px; --lp-nav-mt: 14px; }
        }
      `}</style>

      {/* One fixed-width column, so every block lines up on the same edges. */}
      <div style={{ width: "100%", maxWidth: 320, display: "flex", flexDirection: "column", alignItems: "center" }}>

        {/* Top row: today's date and the theme button */}
        <div style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          {/* The date, and under it the Christmas countdown chip (14-25 Dec on
              Snow day only). Date + chip is about as tall as the 44px theme
              button beside them, so the row barely grows when the chip shows.
              minWidth reserves the date's space before it arrives, so nothing
              jumps. */}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 }}>
            <span style={{ fontFamily: "var(--font-display), monospace", fontSize: 14, color: C.creamDim, minWidth: 90 }}>
              {today}
            </span>
            <TwelveDaysChip summary={summary} />
          </div>
          <button
            onClick={cycleTheme}
            className="px-icon-btn"
            title={`Theme: ${themeLabel(themeMode)} — tap to change`}
            aria-label={`Theme: ${themeLabel(themeMode)}. Tap to change.`}
          >
            <ThemeIcon mode={themeMode} />
          </button>
        </div>

        {/* Logo */}
        <h1 className="lp-in" style={{ margin: "var(--lp-gap-s) 0 0", lineHeight: 1 }}>
          <Logo size="var(--lp-logo)" shadow={5} />
        </h1>

        <p className="lp-in" style={{ fontSize: 17, color: C.cream, margin: "var(--lp-gap-s) 0 0", textAlign: "center", animationDelay: ".05s" }}>
          Name the picture before it&apos;s sharp
        </p>

        {/* The demo: the macaw at the first, blockiest step. Decorative (the
            sentence above says what the game is), so screen readers skip it. */}
        {/* .px-frame (globals.css) = border + hard shadow, candy-cane on Snow day. */}
        <div className="px-frame lp-in" style={{
          marginTop: "var(--lp-gap-m)",
          animationDelay: ".1s",
        }}>
          <PixelImage master={master} res={RES_STEPS[0]} size={184} displaySize="var(--lp-demo)" />
        </div>

        <Hearts left={MAX_GUESSES} total={MAX_GUESSES} label={`${MAX_GUESSES} guesses`} style={{ marginTop: "var(--lp-gap-l)" }} />

        {/* How it plays out: the same picture after each miss. */}
        <div className="lp-in" style={{ display: "flex", gap: 8, marginTop: "var(--lp-gap-m)", animationDelay: ".15s" }}
          role="img" aria-label="The picture gets sharper after each wrong guess">
          {THUMB_STEPS.map((res, i) => (
            <div key={res} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 7 }}>
              <div style={{ border: `3px solid ${C.line}`, boxShadow: `3px 3px 0 ${C.shadow}` }}>
                <PixelImage master={master} res={res} size={48} />
              </div>
              <span aria-hidden="true" style={{ fontFamily: "var(--font-display), monospace", fontSize: 12, color: C.creamDim }}>
                {i + 1}
              </span>
            </div>
          ))}
        </div>

        {/* CTA */}
        <Link href="/play" className="pxbtn px-accent lp-in" onClick={() => track("play_clicked")} style={{
          display: "block",
          textAlign: "center",
          marginTop: "var(--lp-gap-l)",
          padding: "var(--lp-cta-py) 0",
          fontFamily: "var(--font-display), monospace",
          fontWeight: 700,
          fontSize: 18,
          textDecoration: "none",
          width: "100%",
          animationDelay: ".2s",
        }}>
          Play today&apos;s puzzle
        </Link>

        {/* Google Play — secondary to the CTA above: the point of the page is still
            to get people playing, and the app is the same game. Web only. */}
        {isWeb && (
          <a
            href={PLAY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="pxbtn px-panel-btn"
            onClick={() => track("play_store_clicked", { from: "landing" })}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 9,
              marginTop: "var(--lp-gap-s)",
              padding: "11px 0",
              fontFamily: "var(--font-display), monospace",
              fontWeight: 700,
              fontSize: 13,
              textDecoration: "none",
              width: "100%",
            }}
          >
            {/* Play's four-way triangle, drawn inline so there's no external asset
                and no misuse of the official badge artwork. */}
            <svg width="15" height="16" viewBox="0 0 24 26" aria-hidden="true" focusable="false">
              <path d="M1.6.7 14.3 13 1.6 25.3A2.4 2.4 0 0 1 .8 23.5V2.5C.8 1.8 1.1 1.1 1.6.7Z" fill="var(--blue)" />
              <path d="M18.9 8.6 15.9 11.6 3.6 0 18.9 8.6Z" fill="var(--green)" />
              <path d="M18.9 17.4 3.6 26l12.3-11.6 3 3Z" fill="var(--coral, #dc5050)" />
              <path d="M22.9 11.4c1 .6 1 2 0 2.6l-3.4 1.9-3.3-3.3 3.3-3.3 3.4 2.1Z" fill="var(--creamDim)" />
            </svg>
            Get it on Google Play
          </a>
        )}

        {/* Daily reminder — renders only inside the installed app (native plugin
            present); invisible on the website and on builds before the plugin. */}
        <DailyReminder />

        {/* Footer links — required reachable pages (credits for image licences,
            privacy for the store listing). Kept quiet so they don't compete. */}
        <nav style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: 14,
          marginTop: "var(--lp-nav-mt)",
          fontSize: 13,
        }}>
          <Link href="/credits" style={{ color: C.creamDim, textDecoration: "none" }}>Credits</Link>
          <span aria-hidden="true" style={{ color: C.creamDim }}>·</span>
          <Link href="/privacy" style={{ color: C.creamDim, textDecoration: "none" }}>Privacy</Link>
          <span aria-hidden="true" style={{ color: C.creamDim }}>·</span>
          <a href="https://play.google.com/store/apps/details?id=com.penrose.picxle"
             target="_blank" rel="noopener noreferrer"
             onClick={() => track("rate_clicked")}
             style={{ color: C.creamDim, textDecoration: "none" }}>Rate</a>
          <span aria-hidden="true" style={{ color: C.creamDim }}>·</span>
          <a href="mailto:picxlebypenrose@gmail.com?subject=Picxle%20feedback"
             onClick={() => track("feedback_clicked")}
             style={{ color: C.creamDim, textDecoration: "none" }}>Feedback</a>
        </nav>
      </div>
    </div>
  );
}
