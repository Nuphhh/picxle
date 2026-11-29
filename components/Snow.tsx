// Pixel snow for Snow day (see CHRISTMAS_BRIEF.md milestone 6).
//
// About 30 square flakes falling slowly behind every page. Always in the HTML,
// but globals.css hides the whole layer (display: none) unless <html> has
// data-season="christmas". Hidden elements don't animate, so on normal days it
// costs nothing, and on Snow day it's there on the very first frame.
//
// Why it stays smooth on cheap phones: each flake only animates `transform`,
// which the graphics chip can move without the browser re-laying-out the page.
// Each flake is two boxes: the outer one falls, the inner one sways side to
// side, so two simple animations add up to a drifting path.
//
// No hooks and no Math.random(): this renders on the server AND in the
// browser, and both must produce exactly the same HTML. A tiny seeded
// random-number generator gives the same "random" flakes every time.

const FLAKES = 30;
const SIZES = [3, 4, 6]; // px; square, like pixels

// mulberry32: a well-known 6-line random-number generator. Same seed in,
// same sequence out.
function seeded(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rand = seeded(1225);
const flakes = Array.from({ length: FLAKES }, () => {
  const fall = 12 + rand() * 13; // 12-25s per trip down the screen
  const sway = 3 + rand() * 4;   // 3-7s per sway, so it's out of step with the fall
  return {
    left: rand() * 100,               // % across the screen
    top: rand() * 100,                // where it sits if motion is reduced (vh)
    size: SIZES[Math.floor(rand() * SIZES.length)],
    opacity: 0.45 + rand() * 0.5,
    fall,
    sway,
    // A NEGATIVE delay starts the animation part-way through, so on load the
    // flakes are already spread down the screen instead of all at the top.
    fallDelay: -rand() * fall,
    swayDelay: -rand() * sway,
    dx: 6 + rand() * 14, // px of sideways drift
  };
});

const round = (n: number, dp = 2) => Number(n.toFixed(dp));

export default function Snow() {
  return (
    <div className="px-snow" aria-hidden="true">
      {flakes.map((f, i) => (
        <span
          key={i}
          className="px-flake"
          style={{
            left: `${round(f.left)}%`,
            // --y is the flake's resting height; the fall animation uses it too
            // (see globals.css), so motion and stillness share one position.
            ["--y" as string]: `${round(f.top)}vh`,
            animationDuration: `${round(f.fall)}s`,
            animationDelay: `${round(f.fallDelay)}s`,
          }}
        >
          <span
            className="px-flake-sway"
            style={{
              width: f.size,
              height: f.size,
              opacity: round(f.opacity),
              ["--dx" as string]: `${round(f.dx)}px`,
              animationDuration: `${round(f.sway)}s`,
              animationDelay: `${round(f.swayDelay)}s`,
            }}
          />
        </span>
      ))}
    </div>
  );
}
