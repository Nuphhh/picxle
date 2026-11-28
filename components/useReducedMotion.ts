// useReducedMotion(): true when the player has asked their device for less
// motion (iOS "Reduce Motion", Android "Remove animations", Windows
// "Animation effects" off, etc.).
//
// WHY A HOOK, NOT A PLAIN FUNCTION
// The setting can change while the game is open (someone flips it in their
// phone settings and comes back). A plain `matchMedia(...).matches` check
// only reads it once. A hook *subscribes*: when the setting flips, React
// re-renders every component using it, so they pick the new value up at once.
//
// Most motion doesn't need this hook at all: the global block in
// app/globals.css already shortens every CSS animation and transition for
// these players. The hook is for motion driven from JavaScript (timers,
// canvas effects, a sequence of steps) that CSS can't reach.
//
// WHY useSyncExternalStore
// It's React's built-in way to read a value that lives *outside* React (here,
// a browser setting). You give it three things:
//   subscribe         – how to listen for changes (and stop listening)
//   getSnapshot       – how to read the current value in the browser
//   getServerSnapshot – what to use on the server, where there's no window
// The server value (false = "motion is fine") is also what React uses for the
// first render while the page hydrates, so server and browser HTML match and
// there's no hydration warning. A moment later React re-checks in the browser
// and re-renders if the real answer is true.
import { useSyncExternalStore } from "react";

const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(onChange: () => void): () => void {
  // Very old browsers lack matchMedia; then there's nothing to listen to.
  if (typeof window === "undefined" || !window.matchMedia) return () => {};
  const mq = window.matchMedia(QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange); // tidy up on unmount
}

function getSnapshot(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(QUERY).matches;
}

function getServerSnapshot(): boolean {
  return false;
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
