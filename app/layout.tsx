import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Silkscreen, Rubik } from "next/font/google";
import "./globals.css";
import Providers from "./providers";
import ThemeSync from "@/components/ThemeSync";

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
// The two hex colours must match THEME_BG in src/adapters/browser/theme.ts.
const themeScript = `(function(){try{var t=localStorage.getItem('picxle-theme');var d=t==='dark'?true:t==='light'?false:window.matchMedia('(prefers-color-scheme: dark)').matches;var r=document.documentElement;r.dataset.theme=d?'dark':'light';r.style.backgroundColor=d?'#0a0f3d':'#e8ebff';}catch(e){}})();`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${silkscreen.variable} ${rubik.variable}`} suppressHydrationWarning>
      <body>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <ThemeSync />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
