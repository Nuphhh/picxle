import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Silkscreen, Rubik } from "next/font/google";
import "./globals.css";
import Providers from "./providers";
import ThemeSync from "@/components/ThemeSync";
import Snow from "@/components/Snow";
import { SEASON_BG, THEME_BG } from "@/src/adapters/browser/theme";
import { SEASON_PREVIEW_KEY } from "@/src/adapters/browser/season";
import { todaysSeason } from "@/src/composition/season";

// Next.js loads these fonts at build time and serves them from your own domain —
// no Google tracking, no layout shift, faster than a <link> tag in the HTML.

// Display font: a pixel font for the logo, buttons, tags and guess rows.
const silkscreen = Silkscreen({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-display", // available as a CSS variable in every component
  display: "swap",
});

// Body font: a clean rounded sans for sentences, the input and help text.
// Rubik is a "variable" font (one file covers every weight), so no weight list.
const rubik = Rubik({
  subsets: ["latin"],
  variable: "--font-body",
  display: "swap",
});

// Typing this as Next's `Metadata` means a misspelt key (e.g. "opengraph")
// is a compile error instead of a silently missing link preview.
export const metadata: Metadata = {
  metadataBase: new URL("https://picxle.vercel.app"),
  title: "Picxle",
  description: "Guess the pixelated image. It sharpens as you miss.",
  // Default link preview = today's puzzle teaser (the /api/og card). Individual
  // shared results override this with their own puzzle via /s/[date].
  openGraph: {
    title: "Picxle",
    description: "Guess the daily pixelated image before it comes into focus.",
    images: [{ url: "/api/og", width: 1200, height: 1200 }],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Picxle",
    description: "Guess the daily pixelated image before it comes into focus.",
    images: ["/api/og"],
  },
  // Site-ownership proof for directories. Next renders each entry under
  // `other` as <meta name="KEY" content="VALUE"> in the <head> of every page.
  verification: {
    other: {
      "listdle-verification": "65846a65-01a8-4031-a7e2-8dacec41f760",
    },
  },
};

// Runs before React paints. Sets data-theme on <html> so every CSS theme
// token resolves to the correct theme on the very first frame — no flash on
// load, even before React hydrates (notably inside the Capacitor webview).
// Also paints the background colour immediately. Tiny and dependency-free.
// t is "light" | "dark" | "system" (or absent = system). "system"/absent follow
// the OS via prefers-color-scheme. Runs before paint so there's no flash.
//
// Season (Snow day): the server may already have put data-season="christmas"
// on <html> (see below). First, though, the ?season= preview: "christmas" or
// "none" in the address is remembered for this tab (sessionStorage), and
// "?season=auto" forgets it. The preview then wins over the server's answer.
// It has its own try block so blocked storage can't stop the theme being set.
//
// The colours are copied in from theme.ts when the page is built, so this
// script can never disagree with paintTheme()/paintSeason().
const themeScript = `(function(){var r=document.documentElement;try{var k='${SEASON_PREVIEW_KEY}';var p=new URLSearchParams(location.search).get('season');if(p==='christmas'||p==='none')sessionStorage.setItem(k,p);else if(p==='auto')sessionStorage.removeItem(k);var o=sessionStorage.getItem(k);if(o==='christmas')r.dataset.season='christmas';else if(o==='none')delete r.dataset.season;}catch(e){}try{var t=localStorage.getItem('picxle-theme');var d=t==='dark'?true:t==='light'?false:window.matchMedia('(prefers-color-scheme: dark)').matches;var x=r.dataset.season==='christmas';r.dataset.theme=d?'dark':'light';r.style.backgroundColor=x?(d?'${SEASON_BG.christmas.dark}':'${SEASON_BG.christmas.light}'):(d?'${THEME_BG.dark}':'${THEME_BG.light}');}catch(e){}})();`;

// Re-build the pages at most every 10 minutes, so the season on <html> follows
// the date. Must be a plain number (Next reads it without running the code);
// it matches SEASON_REVALIDATE in src/composition/season.ts.
export const revalidate = 600;

export default async function RootLayout({ children }: { children: ReactNode }) {
  // "christmas" on a Snow day, otherwise null (attribute left off entirely).
  const season = await todaysSeason();
  return (
    <html lang="en" className={`${silkscreen.variable} ${rubik.variable}`} data-season={season ?? undefined} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <ThemeSync />
        {/* Hidden by CSS unless data-season is set. Sits behind every page. */}
        <Snow />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
