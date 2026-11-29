"use client";

// THE GAME SCREEN — the "driving adapter" for a human player.
//
// In hexagonal terms this component is just a UI. It doesn't fetch, doesn't
// touch localStorage, and doesn't decide the rules itself:
//   - the RULES (what a guess does, how sharp the image is, the share grid)
//     are pure functions from src/domain
//   - the OUTSIDE WORLD (server, storage, share sheet, analytics) arrives as
//     the `deps` prop, typed by the GameDeps port in src/application/client-ports
// The real deps come from src/composition/browser.ts. Tests pass fakes, which
// is how components/PicxleGame.test.tsx plays whole games with no server.
import { useState, useEffect, useLayoutEffect, useRef, useCallback, type ChangeEvent } from "react";
import Link from "next/link";
import { DICTIONARY, ARTIST_MAP, CATEGORY_HINTS } from "@/data/puzzles";
import type { GameDeps } from "@/src/application/client-ports";
import { browserGameDeps } from "@/src/composition/browser";
import {
  NEW_GAME,
  SKIP_ROW,
  addGuess,
  completionScore,
  guessRow,
  isRevealed,
  resolutionFor,
  resultMessage,
  type GameProgress,
  type GuessRow,
  type Tone,
} from "@/src/domain/game";
import { normaliseGuess } from "@/src/domain/guess";
import { FULL_RES, MAX_GUESSES } from "@/src/domain/rules";
import { SCORES, difficultyOf, type PlayerStats, type PuzzleDistribution } from "@/src/domain/stats";
import { buildShareText } from "@/src/domain/share";
import { suggestAnswers } from "@/src/domain/suggestions";
import { formatCountdown, msUntilNextPuzzle, utcDay } from "@/src/domain/dates";
import type { PuzzleSummary } from "@/src/domain/puzzle";
import { drawImageError, drawPixelated, prepareMaster } from "@/src/adapters/browser/pixelate";
import { getThemeMode, nextThemeMode, applyThemeMode, themeLabel, type ThemeMode } from "@/src/adapters/browser/theme";
import { playReveal, playRetune, revealDuration } from "@/src/adapters/browser/pixel-motion";
import { haptic, hapticsEnabled, hapticsSupported, setHapticsEnabled, setSoundEnabled, soundEnabled } from "@/src/adapters/browser/feel";
import { playSound } from "@/src/adapters/browser/sound";
import { paintSeason } from "@/src/adapters/browser/season";
import { seasonFor } from "@/src/domain/season";
import { CloseButton, Hearts, Logo, PixelArt, PixelSwitch, ThemeIcon, TwelveDaysChip, ICON_CLOSE, ICON_ENLARGE, ICON_HELP, ICON_PERSON } from "@/components/cabinet";
import { PixelBurst, useCountUp } from "@/components/motion";
import { useReducedMotion } from "@/components/useReducedMotion";

// Colours are CSS custom properties (defined in globals.css) driven by the
// data-theme attribute on <html>. Because every value below is a var()
// reference, the rendered markup is identical regardless of theme — so the
// correct theme paints on the very first frame with no flash and no
// hydration mismatch. The -RGB entries compose translucent colours via rgba().
const C = {
  ink:      "var(--ink)",
  ink2:     "var(--ink2)",
  cream:    "var(--cream)",
  creamDim: "var(--creamDim)",
  coral:    "var(--coral)",
  green:    "var(--green)",
  blue:     "var(--blue)",
  line:     "var(--line)",
  greenRGB: "var(--green-rgb)",
  coralRGB: "var(--coral-rgb)",
  blueRGB:  "var(--blue-rgb)",
  // Cabinet theme tokens (see globals.css)
  shadow:     "var(--shadow)",
  accent:     "var(--accent)",
  onAccent:   "var(--on-accent)",
  onGreen:    "var(--on-green)",
  heart:      "var(--heart)",
  heartEmpty: "var(--heart-empty)",
  logo:       "var(--logo)",
  logoShadow: "var(--logo-shadow)",
  active:     "var(--active)",
  tagBg:      "var(--tag-bg)",
  tagFg:      "var(--tag-fg)",
};

// The domain names a colour ("green"); the UI decides what that looks like.
// `Record<Tone, string>` makes TypeScript insist every Tone has an entry.
const TONE_COLOR: Record<Tone, string> = {
  blue: C.logo, // the brand colour per theme: cobalt in light, yellow in dark (cobalt text is unreadable on navy)
  green: C.green,
  cream: C.cream,
  dim: C.creamDim,
  coral: C.coral,
};

// The dimmed backdrop behind every pop-up. A deep navy tint (not plain black)
// so it belongs to the cabinet palette in both themes.
const OVERLAY = {
  position: "fixed", inset: 0, background: "rgba(5,8,40,.88)",
  display: "flex", alignItems: "center", justifyContent: "center",
  zIndex: 100, animation: "overlayIn .15s ease",
} as const;

// The pop-up card itself. Its colour, thick border and hard shadow come from
// the .px-panel class in globals.css, so this only sets size and motion.
// (Setting border/background here would override the class: inline wins.)
const PANEL = {
  width: "min(88vw, 380px)", position: "relative",
  animation: "modalIn .22s cubic-bezier(0.175,0.885,0.32,1.275) both",
} as const;

// Stat boxes (PLAYED / WIN % / ...): square, thick border, pixel-font number.
const STAT_BOX = { flex: 1, textAlign: "center", background: C.ink, border: `3px solid ${C.line}`, padding: "10px 2px" } as const;
const STAT_VALUE = { fontFamily: "var(--font-display), monospace", fontWeight: 700, fontSize: 20, color: C.cream, lineHeight: 1 } as const;
const STAT_LABEL = { fontSize: 9, fontWeight: 600, letterSpacing: "1px", color: C.creamDim, marginTop: 6 } as const;

// Silkscreen's "%" glyph is a squashed blob that reads like a "Z" ("67Z"), so
// the number stays pixel-font and only the % sign switches to Rubik.
function Pct({ value }: { value: number }) {
  return (
    <>
      {value}
      <span style={{ fontFamily: "var(--font-body), sans-serif", fontSize: "0.8em", marginLeft: 1 }}>%</span>
    </>
  );
}

// Small headings inside pop-ups ("GUESS DISTRIBUTION").
const MODAL_LABEL = { fontFamily: "var(--font-display), monospace", fontSize: 11, letterSpacing: "1px", color: C.creamDim, margin: "0 0 10px", textAlign: "center" } as const;

// Shared look for the little "HARD" / "MISS" labels.
const TAG_STYLE = {
  background: C.tagBg,
  color: C.tagFg,
  fontFamily: "var(--font-display), monospace",
  fontSize: 11,
  lineHeight: 1,
  padding: "4px 6px",
  letterSpacing: "0.5px",
} as const;

// Shared with the guess API — the client blocks anything not in the dictionary,
// so if the two normalised differently a player could type a word the server
// would happily accept and be told it isn't a word.
const norm = normaliseGuess;
const DICTIONARY_SET = new Set(DICTIONARY);

export default function PicxleGame({ deps = browserGameDeps }: { deps?: GameDeps }) {
  const { api, progress: store, track } = deps;

  // The pre-paint script in the root layout already applied the correct theme
  // (data-theme on <html>), so colours never flash. We only mirror that choice
  // into React state for the toggle button.
  const [themeMode, setThemeMode] = useState<ThemeMode>("system");
  useEffect(() => {
    setThemeMode(getThemeMode());
    const onChange = () => setThemeMode(getThemeMode());
    window.addEventListener("picxle-themechange", onChange);
    return () => window.removeEventListener("picxle-themechange", onChange);
  }, []);

  const [puzzle, setPuzzle] = useState<PuzzleSummary | null>(null);
  const [puzzleError, setPuzzleError] = useState(false);

  // The whole game state in one value: { guesses, status }. Moves are made by
  // the domain's addGuess(), which returns the next state.
  const [progress, setProgress] = useState<GameProgress>(NEW_GAME);
  const { guesses, status } = progress;

  const [input, setInput] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [shake, setShake] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [imgReady, setImgReady] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [countdown, setCountdown] = useState("");
  const [hintOpen, setHintOpen] = useState(false);
  const [revealedAnswer, setRevealedAnswer] = useState<string | null>(null);
  // Image credit ("Rossysphotos, CC BY 4.0"), sent with the answer once finished.
  const [imageCredit, setImageCredit] = useState<string | null>(null);
  const [stats, setStats] = useState<PuzzleDistribution | null>(null);
  const [playerStreak, setPlayerStreak] = useState<PlayerStats | null>(null);
  const [statsOpen, setStatsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [dictError, setDictError] = useState(false);
  const [showMissedPrompt, setShowMissedPrompt] = useState(false);
  const [yesterdayPuzzle, setYesterdayPuzzle] = useState<PuzzleSummary | null>(null);
  // Guesses already made on yesterday's puzzle, so the prompt can offer to resume.
  const [yesterdayGuesses, setYesterdayGuesses] = useState(0);

  // Design state
  const [inputFocused, setInputFocused] = useState(false);
  // The moment the end-of-game reveal lands: drives the win burst, the green
  // row flash and the loss tint. Cleared again 800ms later.
  const [landing, setLanding] = useState<"won" | "lost" | null>(null);
  // Set on a fresh finish so the stats card can count the streak up from its
  // old value and say "NEW BEST". null = just show the numbers.
  const [streakAnim, setStreakAnim] = useState<{ from: number; newBest: boolean } | null>(null);
  // The two "feel" settings (see src/adapters/browser/feel.ts). Read from
  // localStorage after the page loads, like the theme.
  const [vibrateOn, setVibrateOn] = useState(true);
  const [soundOn, setSoundOn] = useState(false);
  const [canVibrate, setCanVibrate] = useState(false);
  useEffect(() => {
    setVibrateOn(hapticsEnabled());
    setSoundOn(soundEnabled());
    setCanVibrate(hapticsSupported());
  }, []);
  const reducedMotion = useReducedMotion();
  const [barsActive, setBarsActive] = useState(false); // stats bar animation trigger

  // useRef<T>(null) gives a box whose .current is T | null — React fills the
  // canvas/input ones in when the element mounts.
  const srcRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modalCanvasRef = useRef<HTMLCanvasElement>(null);
  const alreadyFinishedOnMount = useRef(false);
  const pendingTodayRef = useRef<PuzzleSummary | null>(null);
  // How many guess rows were already filled when this puzzle was opened. Rows
  // below this number came from a saved game, so they don't animate: only a
  // row the player has just filled in shakes, pops or stamps.
  const rowsAtLoadRef = useRef(0);
  // The resolution last drawn on the canvas, so the drawing effect knows
  // whether this is a step up (animate it) or a fresh load (just draw).
  const prevResRef = useRef<number | null>(null);
  // When the end-of-game reveal will have finished (a Date.now() time). The
  // results card waits until then so it doesn't cover the moment.
  const revealUntilRef = useRef(0);
  const openStatsTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(openStatsTimer.current), []);
  // This player's stats from BEFORE they finished this puzzle, to count the
  // streak up from. Tagged with the puzzle id so a late reply for a different
  // puzzle is ignored.
  const statsBeforeRef = useRef<{ puzzleId: string; stats: PlayerStats } | null>(null);

  const guessesMade = guesses.length;
  const revealed = isRevealed(progress);
  const res = resolutionFor(progress);

  const isYesterdaysPuzzle = !!puzzle && puzzle.date !== utcDay(deps.clock.now());

  // Fetch this player's streak/stats for the results and profile screens.
  // `justFinished` = the puzzle with this id was completed a moment ago, so
  // set up the streak count-up by comparing with the stats from before.
  const loadPlayerStats = (justFinished?: string) => {
    api.playerStats(deps.playerId())
      .then((now) => {
        setPlayerStreak(now);
        if (!justFinished) return;
        const before = statsBeforeRef.current?.puzzleId === justFinished ? statsBeforeRef.current.stats : null;
        setStreakAnim({
          // Without the "before" numbers, a streak that just went up came from one less.
          from: before ? before.current : Math.max(0, now.current - 1),
          // Not on the very first game ever: beating a best of 0 isn't news.
          newBest: !!before && before.played > 0 && now.max > before.max,
        });
      })
      .catch(() => {});
  };

  // "No thanks" is the only thing (besides finishing) that stops us offering
  // yesterday's puzzle, so remember it against that specific puzzle.
  const declineYesterday = () => {
    if (yesterdayPuzzle) {
      store.markDeclined(yesterdayPuzzle.id);
      track("yesterday_declined", { guesses_made: yesterdayGuesses });
    }
    setShowMissedPrompt(false);
    if (pendingTodayRef.current) activatePuzzle(pendingTodayRef.current);
  };

  const activatePuzzle = (data: PuzzleSummary) => {
    setPuzzle(data);
    // The look follows the puzzle on screen, not the calendar: yesterday's
    // Christmas puzzle shows Snow day even on a normal day, and vice versa.
    paintSeason(seasonFor(data));
    api.puzzleStats(data.id).then(setStats).catch(() => {});
    const saved = store.load(data.id);
    rowsAtLoadRef.current = saved?.guesses.length ?? 0;
    if (saved) {
      setProgress(saved);
      if (isRevealed(saved)) alreadyFinishedOnMount.current = true;
    }
    // Still to play: note the streak as it stands, to count up from later.
    if (!saved || !isRevealed(saved)) {
      api.playerStats(deps.playerId())
        .then((stats) => { statsBeforeRef.current = { puzzleId: data.id, stats }; })
        .catch(() => {});
    }
  };

  // Clear everything about the current puzzle before showing another one.
  const resetForNewPuzzle = () => {
    setProgress(NEW_GAME);
    setRevealedAnswer(null);
    setImageCredit(null);
    setStats(null);
    setPlayerStreak(null);
    setLanding(null);
    setStreakAnim(null);
    rowsAtLoadRef.current = 0;
    prevResRef.current = null;
    revealUntilRef.current = 0;
    clearTimeout(openStatsTimer.current); // don't pop up the old puzzle's results
    alreadyFinishedOnMount.current = false;
  };

  const switchToToday = () => {
    resetForNewPuzzle();
    if (pendingTodayRef.current) {
      activatePuzzle(pendingTodayRef.current);
    } else {
      api.todayPuzzle()
        .then((data) => { if (data) activatePuzzle(data); })
        .catch(() => {});
    }
  };

  // Re-read yesterday's progress on every render rather than trusting the value
  // captured at page load — the player may have just finished it in this session,
  // in which case the results screen must stop offering it.
  const yesterdaySaved = yesterdayPuzzle ? store.load(yesterdayPuzzle.id) : null;
  const yesterdayUnfinished =
    !!yesterdayPuzzle && (!yesterdaySaved || !isRevealed(yesterdaySaved));
  const yesterdaySoFar = yesterdaySaved?.guesses.length ?? 0;

  // Jump to yesterday's puzzle from the results screen. Same reset as
  // switchToToday; activatePuzzle then restores any saved guesses, so a
  // part-played puzzle picks up where it left off rather than restarting.
  const switchToYesterday = () => {
    if (!yesterdayPuzzle) return;
    track("yesterday_opened", {
      from: "after_today",
      resumed: yesterdayGuesses > 0,
      guesses_made: yesterdayGuesses,
    });
    resetForNewPuzzle();
    setStatsOpen(false);
    activatePuzzle(yesterdayPuzzle);
  };

  useEffect(() => {
    Promise.all([api.todayPuzzle(), api.yesterdayPuzzle()])
      .then(([today, yesterday]) => {
        if (!today) { setPuzzleError(true); return; }
        // Keep offering yesterday's puzzle until it is actually FINISHED (won/lost)
        // or the player has explicitly said no. Checking only "is there a saved
        // entry" would hide the offer forever, because the autosave effect writes
        // an entry the moment the puzzle is opened — so someone who tapped in and
        // closed the app mid-puzzle could never get back to it.
        const saved = yesterday ? store.load(yesterday.id) : null;
        const finished = saved ? isRevealed(saved) : false;
        const declined = yesterday ? store.isDeclined(yesterday.id) : false;

        // Hold on to yesterday's puzzle whenever it is unfinished — even if the
        // player declined the prompt. Declining means "not before today's", not
        // "never": players finish today's, want to keep going, and expect to find
        // yesterday's waiting. It is offered again on the results screen.
        const unfinished = !!yesterday && !finished;
        if (unfinished) {
          setYesterdayPuzzle(yesterday);
          setYesterdayGuesses(saved?.guesses.length ?? 0);
        }
        pendingTodayRef.current = today;

        if (unfinished && !declined) setShowMissedPrompt(true);
        else activatePuzzle(today);
      })
      .catch(() => setPuzzleError(true));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Autosave after every move.
  useEffect(() => {
    if (!puzzle) return;
    store.save(puzzle.id, progress);
  }, [puzzle, progress]); // eslint-disable-line react-hooks/exhaustive-deps

  // Once the game is over, ask the server for the answer. (It refuses while
  // the player is still guessing — that's what keeps the answer secret.)
  useEffect(() => {
    if (status === "playing" || !puzzle) return;
    api.reveal(puzzle.id, deps.playerId())
      .then((data) => {
        setRevealedAnswer(data.answer);
        setImageCredit(data.attribution);
      })
      .catch(() => {});
  }, [status, puzzle]); // eslint-disable-line react-hooks/exhaustive-deps

  // Once the game is over: record the result (once ever per puzzle), then
  // load everyone's distribution and this player's streak.
  useEffect(() => {
    if (status === "playing" || !puzzle) return;
    const fetchDistribution = () => {
      const openOnComplete = !alreadyFinishedOnMount.current;
      api.puzzleStats(puzzle.id)
        .then((data) => {
          setStats(data);
          if (!openOnComplete) return;
          // Let the reveal finish first (it's under 0.7s, and 0 with reduced
          // motion). The game itself is already over and saved; this only
          // decides when the card slides in.
          const wait = Math.max(0, revealUntilRef.current - Date.now());
          clearTimeout(openStatsTimer.current);
          openStatsTimer.current = setTimeout(() => setStatsOpen(true), wait);
        })
        .catch(() => {});
    };
    if (!store.isRecorded(puzzle.id)) {
      track("puzzle_completed", { result: status, guesses: guesses.length, category: puzzle.category, puzzle_date: puzzle.date });
      if (status === "won") deps.onWin();
      api.recordCompletion({ puzzleId: puzzle.id, guessesTaken: completionScore(progress), playerId: deps.playerId() })
        .then(() => {
          store.markRecorded(puzzle.id);
          fetchDistribution();
          loadPlayerStats(puzzle.id);
        })
        .catch(() => {});
    } else {
      fetchDistribution();
      loadPlayerStats();
    }
  }, [status, puzzle]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fire once per puzzle when it's first shown — the denominator for "viewed
  // but didn't finish" (abandonment), and the entry point of the play funnel.
  const viewedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!puzzle || viewedRef.current === puzzle.id) return;
    viewedRef.current = puzzle.id;
    track("puzzle_viewed", { puzzle_date: puzzle.date, category: puzzle.category });
  }, [puzzle]); // eslint-disable-line react-hooks/exhaustive-deps

  // Download the image once per puzzle and prepare the 440×440 master copy
  // that every pixelation step is drawn from.
  useEffect(() => {
    if (!puzzle) return;
    setImgReady(false);
    srcRef.current = null;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = api.imageUrl(puzzle.id);
    img.onload = () => {
      srcRef.current = prepareMaster(img, puzzle.category);
      setImgReady(true);
    };
    img.onerror = () => {
      if (canvasRef.current) drawImageError(canvasRef.current);
    };
  }, [puzzle]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Draw the picture ──
  // Runs whenever the resolution changes (or the image finishes loading) and
  // picks one of three ways to get there:
  //   1. first draw, or reduced motion  → draw it instantly
  //   2. a miss: one step sharper        → the "re-tune" (playRetune)
  //   3. the game just ended             → race to full (playReveal)
  // Reloading a finished puzzle is case 1: there's no "previous" resolution
  // yet, so it just shows the full picture with nothing replayed.
  // Returning the animation's cancel function means: if `res` changes again
  // mid-animation (fast tapping), React stops the old one before starting the
  // new one, so two animations never fight over the canvas.
  useEffect(() => {
    const cv = canvasRef.current;
    const src = srcRef.current;
    if (!cv || !src) return; // image not loaded yet; we'll be back when it is
    const from = prevResRef.current;
    prevResRef.current = res;
    if (from === null || from === res || reducedMotion) {
      drawPixelated(cv, src, res);
      return;
    }
    if (res === FULL_RES) {
      // The race, plus most of the burst (the card covers its faded tail).
      revealUntilRef.current = Date.now() + revealDuration(from) + 450;
      const ended = status === "won" ? "won" : "lost";
      return playReveal(cv, src, from, () => setLanding(ended));
    }
    deps.feel?.("sharpen");
    return playRetune(cv, src, from, res);
  }, [res, imgReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // The burst, row flash and tint are done by 800ms; remove them from the page.
  useEffect(() => {
    if (!landing) return;
    const t = setTimeout(() => setLanding(null), 800);
    return () => clearTimeout(t);
  }, [landing]);

  useEffect(() => {
    if (!isExpanded) return;
    const cv = modalCanvasRef.current;
    const src = srcRef.current;
    if (!cv || !src) return;
    drawPixelated(cv, src, res);
  }, [isExpanded, res, imgReady]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setIsExpanded(false); setHintOpen(false); setStatsOpen(false); setProfileOpen(false); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    document.body.style.background = C.ink;
  }, []);

  // Trigger bar animation after a stats card (results or profile) has opened
  // and rendered: the bars start at 0 width, then grow to their real width.
  useEffect(() => {
    if (statsOpen || profileOpen) {
      setBarsActive(false);
      const t = setTimeout(() => setBarsActive(true), 80);
      return () => clearTimeout(t);
    }
  }, [statsOpen, profileOpen]);

  // The streak count-up and "NEW BEST" play once, the first time the results
  // card opens after finishing. Closing the card ends them for good.
  useEffect(() => {
    if (!statsOpen) setStreakAnim(null);
  }, [statsOpen]);
  const streakShown = useCountUp(playerStreak?.current ?? 0, statsOpen && streakAnim ? streakAnim.from : null);

  // "NEXT PICXLE IN 04:12:09" — ticks every second once the game is over.
  useEffect(() => {
    if (status === "playing") return;
    const tick = () => setCountdown(formatCountdown(msUntilNextPuzzle(deps.clock.now())));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setInput(val);
    setDictError(false);
    // The ranking rules live in src/domain/suggestions.ts (and are tested there).
    setSuggestions(suggestAnswers(val, DICTIONARY, ARTIST_MAP));
  };

  // Picking a suggestion closes the keyboard on purpose: on a phone the GUESS
  // button sits underneath it, so this brings the button back into view.
  const selectSuggestion = (word: string) => {
    setInput(word);
    setSuggestions([]);
    inputRef.current?.blur();
  };

  // ── Which way the suggestion list opens ──
  // The list normally drops BELOW the guess box. On a phone the keyboard covers
  // the bottom of the screen, so below is exactly where the list gets hidden.
  // window.visualViewport is the part of the page actually visible right now
  // (it shrinks when the keyboard opens), so we measure the room above and
  // below the box inside it and open upward when there isn't room below.
  const inputRef = useRef<HTMLInputElement>(null);
  const [dropUp, setDropUp] = useState(false);
  const [listMaxH, setListMaxH] = useState(220);
  const placeSuggestions = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const vv = window.visualViewport;
    const box = el.getBoundingClientRect();
    const visibleTop = vv ? vv.offsetTop : 0;
    const visibleBottom = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const roomBelow = visibleBottom - box.bottom - 8;
    const roomAbove = box.top - visibleTop - 8;
    const up = roomBelow < 160 && roomAbove > roomBelow;
    setDropUp(up);
    // Never taller than the room it has — or 220px, which keeps it over the
    // guess rows and off the picture.
    setListMaxH(Math.max(100, Math.min(220, up ? roomAbove : roomBelow)));
  }, []);
  // useLayoutEffect runs before the browser paints, so the list never flashes
  // in the wrong direction first. Re-measure while it's open, because iOS
  // scrolls the page and resizes the visible area as the keyboard animates in.
  const suggestionsOpen = suggestions.length > 0;
  useLayoutEffect(() => {
    if (!suggestionsOpen) return;
    placeSuggestions();
    const vv = window.visualViewport;
    if (!vv) return;
    vv.addEventListener("resize", placeSuggestions);
    vv.addEventListener("scroll", placeSuggestions);
    window.addEventListener("scroll", placeSuggestions);
    return () => {
      vv.removeEventListener("resize", placeSuggestions);
      vv.removeEventListener("scroll", placeSuggestions);
      window.removeEventListener("scroll", placeSuggestions);
    };
  }, [suggestionsOpen, placeSuggestions]);

  // ── Park the guess box just above the keyboard ──
  // When you tap the box, the phone's keyboard slides up over the bottom of the
  // screen. The browser tries to scroll the box into view itself, but on iPhone
  // it often leaves it hidden behind the keyboard or Chrome's toolbar. So once
  // the keyboard has FINISHED opening, we scroll the page one time so the box's
  // bottom edge sits 12px above the keyboard. That also leaves as much of the
  // picture as possible visible above it. After that one nudge we let go — you
  // can scroll freely, and we don't fight you.
  //
  // How we know the keyboard has finished: visualViewport (the visible part of
  // the page) fires "resize" events while the keyboard animates. We wait until
  // they've stopped for 120ms ("debouncing"), then measure. If the visible area
  // never shrank, there's no on-screen keyboard (a computer), so we don't scroll.
  const stopKeyboardWatch = useRef<(() => void) | null>(null);
  const placeInputAboveKeyboard = useCallback(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    stopKeyboardWatch.current?.(); // cancel any watch left over from a previous tap
    const heightBefore = vv.height;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      vv.removeEventListener("resize", onResize);
      clearTimeout(settleTimer);
      clearTimeout(giveUpTimer);
      stopKeyboardWatch.current = null;
    };
    const onResize = () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        stop();
        const el = inputRef.current;
        if (!el || document.activeElement !== el) return; // they tapped away already
        if (vv.height > heightBefore - 120) return;       // visible area barely changed: no keyboard
        const box = el.getBoundingClientRect();
        const keyboardTop = vv.offsetTop + vv.height;     // bottom of what you can see
        const distance = box.bottom - (keyboardTop - 12);
        if (Math.abs(distance) > 4) window.scrollBy({ top: distance, behavior: "smooth" });
      }, 120);
    };
    // If no keyboard shows up within 1.2s (e.g. a hardware keyboard), give up.
    const giveUpTimer = setTimeout(stop, 1200);
    stopKeyboardWatch.current = stop;
    vv.addEventListener("resize", onResize);
  }, []);
  // Tidy up the listener if the game unmounts mid-watch.
  useEffect(() => () => stopKeyboardWatch.current?.(), []);

  // "Not in the answer list": shake the guess box (a wrong GUESS shakes its row instead).
  const shakeBriefly = () => {
    setShake(true);
    setTimeout(() => setShake(false), 300);
  };

  const submit = async () => {
    if (status !== "playing" || !puzzle || isSubmitting) return;
    const g = norm(input);
    if (!g) return;
    if (!DICTIONARY_SET.has(g)) {
      setDictError(true);
      shakeBriefly();
      return;
    }
    deps.feel?.("submit"); // a light tap the moment the guess goes in
    setIsSubmitting(true);
    const result = await api.submitGuess(puzzle.id, deps.playerId(), { guess: g });
    setIsSubmitting(false);
    // The server keeps the real guess count — if it didn't record this one
    // (network blip, or it says the puzzle's already over), don't burn a guess.
    if (!result) return;
    const { correct } = result;
    const next = addGuess(progress, guessRow(input.trim(), correct));
    setProgress(next);
    // guess (a dictionary subject, not free text/PII) lets us spot where people
    // stall and which wrong answers are common per puzzle.
    track("guess_submitted", { guess_number: next.guesses.length, correct, guess: g });
    setInput("");
    setSuggestions([]);
    // The new row shakes on its own (see the guess rows below); this is the buzz/sound.
    deps.feel?.(next.status === "won" ? "win" : next.status === "lost" ? "loss" : "miss");
  };

  // Skips go through the server too: they use up a guess, and the server has
  // to count them or it would think a player who skipped hasn't finished.
  const skip = async () => {
    if (status !== "playing" || !puzzle || isSubmitting) return;
    deps.feel?.("skip");
    setIsSubmitting(true);
    const result = await api.submitGuess(puzzle.id, deps.playerId(), { skip: true });
    setIsSubmitting(false);
    if (!result) return;
    setSuggestions([]);
    const next = addGuess(progress, SKIP_ROW);
    setProgress(next);
    track("guess_skipped", { guess_number: next.guesses.length });
    if (next.status === "lost") deps.feel?.("loss");
  };

  const shareGrid = async () => {
    if (!puzzle) return;
    track("result_shared", { result: status, guesses: guesses.length });
    // Phone: OS share sheet. Desktop: clipboard. (See src/adapters/browser/share.ts.)
    const outcome = await deps.share(buildShareText(progress, puzzle.date));
    if (outcome !== "copied") return;
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  // Always MAX_GUESSES rows; null = not used yet.
  const rows: (GuessRow | null)[] = Array.from({ length: MAX_GUESSES }, (_, i) => guesses[i] ?? null);

  if (puzzleError) {
    return (
      <div style={{ background: C.ink, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: C.creamDim, fontFamily: "var(--font-body), sans-serif", fontSize: 14 }}>
        No puzzle today — check back tomorrow.
      </div>
    );
  }

  if (showMissedPrompt && yesterdayPuzzle) {
    return (
      <div className="page-root" style={{ background: C.ink, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "40px 24px", fontFamily: "var(--font-body), sans-serif" }}>
        <h1 style={{ margin: "0 0 32px" }}>
          <Logo size={44} shadow={4} />
        </h1>
        <div className="px-panel" style={{ padding: "28px 24px", width: "calc(100% - 10px)", maxWidth: 340, textAlign: "center" }}>
          <p style={{ fontFamily: "var(--font-display), monospace", fontWeight: 800, fontSize: 20, color: C.cream, margin: "0 0 10px" }}>
            {yesterdayGuesses > 0
              ? "You didn't finish yesterday's puzzle."
              : "You missed yesterday's puzzle."}
          </p>
          <p style={{ fontSize: 13, color: C.creamDim, lineHeight: 1.7, margin: "0 0 28px" }}>
            {yesterdayGuesses > 0
              ? `Your ${yesterdayGuesses} ${yesterdayGuesses === 1 ? "guess is" : "guesses are"} saved — pick up where you left off.`
              : "Want to play it now before today's?"}
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
            <button className="pxbtn px-accent" onClick={() => { setShowMissedPrompt(false); track("yesterday_opened", { resumed: yesterdayGuesses > 0, guesses_made: yesterdayGuesses }); activatePuzzle(yesterdayPuzzle); }}
              style={{ padding: "13px 0", fontWeight: 700, fontFamily: "var(--font-display), monospace", fontSize: 16, cursor: "pointer", width: "100%" }}>
              {yesterdayGuesses > 0
                ? `Resume yesterday's (${yesterdayGuesses}/${MAX_GUESSES})`
                : "Play yesterday's"}
            </button>
            <button className="pxbtn px-panel-btn" onClick={declineYesterday}
              style={{ padding: "12px 0", fontWeight: 700, fontFamily: "var(--font-display), monospace", fontSize: 13, cursor: "pointer", width: "100%" }}>
              No thanks — play today&apos;s
            </button>
          </div>
          <p style={{ fontSize: 11, color: C.creamDim, lineHeight: 1.6, margin: "16px 0 0", opacity: 0.75 }}>
            We&apos;ll keep offering it until you finish it or say no.
          </p>
        </div>
      </div>
    );
  }

  if (!puzzle) {
    return (
      <div style={{ background: C.ink, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: C.creamDim, fontFamily: "var(--font-body), sans-serif", fontSize: 13, letterSpacing: "1px" }}>
        LOADING…
      </div>
    );
  }

  return (
    <div
      className="page-root"
      style={{
        background: C.ink, // flat: the cabinet look has no soft gradients
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        padding: "var(--px-pad-top) 18px var(--px-pad-bottom)",
        fontFamily: "var(--font-body), sans-serif",
        color: C.cream,
        animation: "pageIn .35s ease both",
      }}
    >
      <style>{`
        @keyframes shk {
          0%,100% { transform: translateX(0) }
          20%      { transform: translateX(-8px) }
          40%      { transform: translateX(6px) }
          60%      { transform: translateX(-4px) }
          80%      { transform: translateX(2px) }
        }
        @keyframes pop {
          0%   { transform: scale(.86) translateY(6px); opacity: 0 }
          65%  { transform: scale(1.04) translateY(-2px); opacity: 1 }
          100% { transform: scale(1) translateY(0); opacity: 1 }
        }
        @keyframes modalIn {
          from { transform: scale(0.95) translateY(10px); opacity: 0 }
          to   { transform: scale(1) translateY(0); opacity: 1 }
        }
        @keyframes overlayIn {
          from { opacity: 0 }
          to   { opacity: 1 }
        }
        @keyframes dropIn {
          from { opacity: 0; transform: translateY(-5px) }
          to   { opacity: 1; transform: translateY(0) }
        }
        @keyframes pageIn {
          from { opacity: 0; transform: translateY(10px) }
          to   { opacity: 1; transform: translateY(0) }
        }
        /* .pxbtn and the other button shapes live in globals.css */
        input::placeholder { color: ${C.creamDim}; opacity: .6 }
        @keyframes riseIn {
          from { opacity: 0; transform: translateY(5px) }
          to   { opacity: 1; transform: translateY(0) }
        }
        /* 44px tall rows = Apple's minimum comfortable touch target. */
        .px-suggestion { flex-shrink: 0; min-height: 44px; box-sizing: border-box; display: flex; align-items: center; padding: 10px 14px; font-size: 15px; color: ${C.cream}; cursor: pointer; border-bottom: 2px solid ${C.line}; transition: background .1s ease; -webkit-tap-highlight-color: transparent; user-select: none; }
        .px-suggestion:hover, .px-suggestion:active { background: ${C.ink}; }
        .px-suggestion:last-child { border-bottom: none; }
        /* Flipped list: the dividers have to flip too, or the row next to the box
           gets a doubled border. */
        .px-sugg-up .px-suggestion { border-bottom: none; border-top: 2px solid ${C.line}; }
        .px-sugg-up .px-suggestion:last-child { border-top: none; }
      `}</style>

      {/* ── Header ── */}
      {/* Two rows: the buttons, then the logo on a row of its own.
          The logo used to sit BETWEEN the buttons, which kept it tiny (it had
          to fit in ~108px) and made it look off-centre: two buttons on the
          left and one on the right left it 10px from one neighbour and 60px
          from the other. On its own row it can be big and is plainly centred.
          Its size and spacing live in globals.css (--px-logo, --px-logo-mt). */}
      <div style={{ marginBottom: "var(--px-head-mb)", width: "min(316px, 100%)" }}>
        {/* space-between pushes the two groups to opposite edges. */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              className="px-icon-btn"
              onClick={() => {
                setProfileOpen(true);
                if (!playerStreak) loadPlayerStats();
              }}
              title="Your profile"
              aria-label="Your profile"
            >
              <PixelArt rows={ICON_PERSON} size={18} />
            </button>
            <button className="px-icon-btn" onClick={() => setHelpOpen(true)} title="How to play" aria-label="How to play">
              <PixelArt rows={ICON_HELP} size={15} />
            </button>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button
              className="px-icon-btn"
              onClick={() => { const next = nextThemeMode(themeMode); applyThemeMode(next); setThemeMode(next); }}
              title={`Theme: ${themeLabel(themeMode)} — tap to change`}
              aria-label={`Theme: ${themeLabel(themeMode)}. Tap to change.`}
            >
              <ThemeIcon mode={themeMode} />
            </button>
          </div>
        </div>

        <h1 style={{ margin: "var(--px-logo-mt) 0 0", lineHeight: 1, textAlign: "center", whiteSpace: "nowrap" }}>
          <Link href="/" aria-label="Back to Picxle home" style={{ textDecoration: "none", display: "inline-block" }}>
            <Logo size="var(--px-logo)" shadow={4} />
          </Link>
        </h1>

        <p style={{ margin: "8px 0 0", fontSize: 12, color: C.creamDim, letterSpacing: "1px", textAlign: "center", display: "var(--px-tagline)" }}>
          GUESS THE IMAGE · IT SHARPENS AS YOU MISS
        </p>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
          <button
            onClick={() => setHintOpen(true)}
            style={{
              padding: "4px 10px", borderRadius: 0, border: `3px solid ${C.line}`, background: C.ink2,
              fontFamily: "var(--font-display), monospace", fontSize: 12, color: C.cream, cursor: "pointer",
            }}
          >
            {puzzle.category.toUpperCase()} ›
          </button>
          {(() => {
            const label = stats && difficultyOf(stats); // null until 5+ players
            if (!label) return null;
            return <span style={{ ...TAG_STYLE, fontSize: 12, padding: "7px 8px" }}>{label}</span>;
          })()}
          <TwelveDaysChip summary={puzzle} />
        </div>
      </div>

      {/* ── Category hint modal ── */}
      {hintOpen && (
        <div onClick={() => setHintOpen(false)} style={OVERLAY}>
          <div onClick={(e) => e.stopPropagation()} className="px-panel" style={{ ...PANEL, padding: "22px 20px", maxHeight: "75vh", display: "flex", flexDirection: "column" }}>
            <CloseButton onClick={() => setHintOpen(false)} />
            {/* paddingRight keeps the heading clear of the close button */}
            <p style={{ fontFamily: "var(--font-display), monospace", fontWeight: 700, fontSize: 18, color: C.cream, margin: "0 0 6px", paddingRight: 52, textTransform: "uppercase" }}>{puzzle.category}</p>
            <p style={{ fontSize: 12, color: C.creamDim, margin: "0 0 16px", paddingRight: 40, lineHeight: 1.5 }}>Examples from this category — your answer is something like these.</p>
            <div style={{ overflowY: "auto", display: "flex", flexWrap: "wrap", gap: 8 }}>
              {(CATEGORY_HINTS[puzzle.category] ?? []).map((item) => (
                <span key={item} style={{ padding: "4px 8px", border: `2px solid ${C.line}`, background: C.ink, fontSize: 12, color: C.cream }}>{item}</span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Stats modal ── */}
      {statsOpen && stats && (
        <div onClick={() => setStatsOpen(false)} style={OVERLAY}>
          <div onClick={(e) => e.stopPropagation()} className="px-panel" style={PANEL}>
            <CloseButton onClick={() => setStatsOpen(false)} />

            {/* 90vh minus room for the border and shadow, so the card never runs off-screen */}
            <div style={{ maxHeight: "calc(90vh - 20px)", overflowY: "auto" }}>
              <div style={{ width: "100%", height: "min(55vw, 220px)", overflow: "hidden", borderBottom: `3px solid ${C.line}` }}>
                <img src={api.imageUrl(puzzle.id)} alt="today's puzzle" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
              </div>

              {revealedAnswer && (
                <p style={{ textAlign: "center", margin: "14px 20px 0", fontSize: 13, color: C.creamDim }}>
                  it was{" "}
                  <span style={{ color: C.cream, fontWeight: 700, textTransform: "uppercase", letterSpacing: "1px" }}>
                    {revealedAnswer}
                  </span>
                </p>
              )}

              {/* CC-BY needs a credit where the image is shown. The credits page
                  only lists a puzzle once its day is over, so today's lives here. */}
              {imageCredit && (
                <p style={{ textAlign: "center", margin: "4px 20px 0", fontSize: 11, color: C.creamDim }}>
                  Image: {imageCredit} ·{" "}
                  <a href="/credits" style={{ color: C.creamDim }}>credits</a>
                </p>
              )}

              <div style={{ padding: "8px 20px 0", textAlign: "center" }}>
                {(() => {
                  const { text, tone } = resultMessage(progress);
                  const color = TONE_COLOR[tone];
                  return <p style={{ fontFamily: "var(--font-display), monospace", fontWeight: 700, fontSize: 20, color, margin: 0 }}>{text}</p>;
                })()}
              </div>

              <div style={{ padding: "16px 20px 20px" }}>
                {playerStreak && (
                  <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
                    {[
                      { label: "PLAYED", value: playerStreak.played },
                      { label: "WIN %",  value: <Pct value={playerStreak.winPct} /> },
                      { label: "STREAK", value: streakShown }, // counts up after a finish
                      { label: "BEST",   value: playerStreak.max },
                    ].map(({ label, value }) => (
                      <div key={label} style={{ ...STAT_BOX, position: "relative" }}>
                        <div style={STAT_VALUE}>{value}</div>
                        <div style={STAT_LABEL}>{label}</div>
                        {/* Pops in once the streak has finished counting up. */}
                        {label === "BEST" && streakAnim?.newBest && (
                          <span className="px-new-best" style={{
                            ...TAG_STYLE, fontSize: 9, padding: "3px 4px", whiteSpace: "nowrap",
                            background: C.accent, color: C.onAccent, border: `2px solid ${C.line}`,
                            position: "absolute", top: -12, right: -6, pointerEvents: "none",
                            animationDelay: reducedMotion ? "0s" : "600ms",
                          }}>NEW BEST</span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <p style={MODAL_LABEL}>GUESS DISTRIBUTION</p>
                {(() => {
                  const maxCount = Math.max(...Object.values(stats.counts), 1);
                  return SCORES.map((n) => {
                    const count = stats.counts[n] ?? 0;
                    const pct = stats.total > 0 ? Math.round((count / stats.total) * 100) : 0;
                    const barPct = Math.round((count / maxCount) * 100);
                    const isMe = (status === "won" && n === guesses.length) || (status === "lost" && n === 6);
                    // Everyone's bars are cobalt; YOUR result is the yellow one.
                    const barColor = isMe ? C.accent : C.blue;
                    // Bars animate from 0 → target width after modal opens (barsActive state)
                    const targetWidth = count > 0 ? `${Math.max(barPct, 8)}%` : "4%";
                    return (
                      <div key={n} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                        <span style={{ width: 14, textAlign: "right", fontSize: 13, color: isMe ? C.cream : C.creamDim, fontWeight: isMe ? 700 : 400, flexShrink: 0 }}>
                          {n === 6 ? "X" : n}
                        </span>
                        <div style={{ flex: 1, background: C.ink, height: 22, overflow: "hidden" }}>
                          <div style={{
                            height: "100%",
                            width: barsActive ? targetWidth : "0%",
                            background: barColor,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "flex-end",
                            paddingRight: 7,
                            // steps(6): the bar fills in 6 chunky jumps, like a pixel meter.
                            transition: `width .5s steps(6) ${n * 40}ms`,
                          }}>
                            {count > 0 && barsActive && <span style={{ fontSize: 10, fontWeight: 700, color: isMe ? C.onAccent : "#fff" }}>{pct}%</span>}
                          </div>
                        </div>
                      </div>
                    );
                  });
                })()}
                <p style={{ fontSize: 11, color: C.creamDim, textAlign: "center", margin: "12px 0 0", letterSpacing: "0.5px" }}>
                  {stats.total.toLocaleString()} {stats.total === 1 ? "player" : "players"} today
                </p>

                <button className="pxbtn px-accent" onClick={shareGrid}
                  style={{ marginTop: 18, width: "100%", padding: "11px 0", fontWeight: 700, fontFamily: "var(--font-display), monospace", fontSize: 16, cursor: "pointer" }}>
                  {/* Always "share" — that's the intent. Copying is just how it's done on a
    desktop, and the COPIED confirmation says so after the fact. */}
{copied ? "COPIED ✓" : "SHARE RESULT"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Profile modal ── */}
      {helpOpen && (
        <div onClick={() => setHelpOpen(false)} style={OVERLAY}>
          <div onClick={(e) => e.stopPropagation()} className="px-panel" style={{ ...PANEL, maxHeight: "calc(90vh - 20px)", overflowY: "auto" }}>
            <CloseButton onClick={() => setHelpOpen(false)} />
            <div style={{ padding: "22px 22px 22px" }}>
              <h2 style={{ fontFamily: "var(--font-display), monospace", fontWeight: 700, fontSize: 20, color: C.cream, margin: "0 0 8px", paddingRight: 52, lineHeight: 1.2 }}>HOW TO PLAY</h2>
              <p style={{ fontSize: 13, color: C.creamDim, margin: "0 0 18px", lineHeight: 1.6 }}>Guess the daily image before it comes into focus.</p>
              <ol style={{ margin: 0, paddingLeft: 20, color: C.cream, fontSize: 14, lineHeight: 1.7 }}>
                <li style={{ marginBottom: 8 }}>A new <strong>pixelated image</strong> appears each day — blocky and hard to make out.</li>
                <li style={{ marginBottom: 8 }}>Type your guess and <strong>pick from the suggestions</strong>.</li>
                <li style={{ marginBottom: 8 }}>Every <strong>wrong guess sharpens</strong> the picture one step.</li>
                <li style={{ marginBottom: 8 }}>You get <strong>5 guesses</strong> — solve it before it&apos;s fully revealed.</li>
                <li><strong>Share</strong> your emoji result and keep your streak going.</li>
              </ol>
              <p style={{ fontSize: 12, color: C.creamDim, textAlign: "center", margin: "18px 0 0", letterSpacing: "0.3px" }}>🟩 correct &nbsp;·&nbsp; 🟥 wrong &nbsp;·&nbsp; ⬜ skipped</p>
              <button onClick={() => setHelpOpen(false)} className="pxbtn px-accent" style={{ marginTop: 20, width: "100%", padding: "11px 0", fontWeight: 700, fontFamily: "var(--font-display), monospace", fontSize: 15, cursor: "pointer" }}>Got it</button>
            </div>
          </div>
        </div>
      )}

      {profileOpen && (
        <div onClick={() => setProfileOpen(false)} style={OVERLAY}>
          <div onClick={(e) => e.stopPropagation()} className="px-panel" style={{ ...PANEL, maxHeight: "calc(90vh - 20px)", overflowY: "auto" }}>
            <CloseButton onClick={() => setProfileOpen(false)} />

            <div style={{ padding: "22px 20px 20px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 20 }}>
                {/* Square pixel avatar, same person icon as the header button */}
                <div style={{ width: 44, height: 44, background: C.accent, color: C.onAccent, border: `3px solid ${C.line}`, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                  <PixelArt rows={ICON_PERSON} size={20} />
                </div>
                <div>
                  <p style={{ fontFamily: "var(--font-display), monospace", fontWeight: 700, fontSize: 18, color: C.cream, margin: 0 }}>GUEST</p>
                  <p style={{ fontSize: 12, color: C.creamDim, margin: "2px 0 0" }}>anonymous player</p>
                </div>
              </div>

              {playerStreak ? (
                <>
                  <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
                    {[
                      { label: "PLAYED",       value: playerStreak.played },
                      { label: "WIN %",        value: <Pct value={playerStreak.winPct} /> },
                      { label: "STREAK",       value: playerStreak.current },
                      { label: "BEST",         value: playerStreak.max }, // same label as the stats pop-up; "BEST STREAK" wrapped onto two lines
                    ].map(({ label, value }) => (
                      <div key={label} style={STAT_BOX}>
                        <div style={STAT_VALUE}>{value}</div>
                        <div style={STAT_LABEL}>{label}</div>
                      </div>
                    ))}
                  </div>

                  <p style={MODAL_LABEL}>YOUR GUESS DISTRIBUTION</p>
                  {(() => {
                    const counts = playerStreak.counts;
                    const total = playerStreak.played;
                    const maxCount = Math.max(...Object.values(counts), 1);
                    return SCORES.map((n) => {
                      const count = counts[n] ?? 0;
                      const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                      const barPct = Math.round((count / maxCount) * 100);
                      return (
                        <div key={n} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                          <span style={{ width: 14, textAlign: "right", fontSize: 13, color: C.creamDim, flexShrink: 0 }}>{n === 6 ? "X" : n}</span>
                          <div style={{ flex: 1, background: C.ink, height: 22, overflow: "hidden" }}>
                            <div style={{
                              height: "100%",
                              width: barsActive ? (count > 0 ? `${Math.max(barPct, 8)}%` : "4%") : "0%",
                              background: n === 6 ? C.coral : C.blue,
                              display: "flex", alignItems: "center", justifyContent: "flex-end", paddingRight: 7,
                              transition: `width .5s steps(6) ${n * 40}ms`,
                            }}>
                              {count > 0 && <span style={{ fontSize: 10, fontWeight: 700, color: "#fff" }}>{pct}%</span>}
                            </div>
                          </div>
                        </div>
                      );
                    });
                  })()}
                </>
              ) : (
                <p style={{ textAlign: "center", color: C.creamDim, fontSize: 13 }}>Loading…</p>
              )}

              {/* Device settings, saved on this phone/browser (see feel.ts for why). */}
              <p style={{ ...MODAL_LABEL, margin: "22px 0 10px" }}>SETTINGS</p>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {canVibrate && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <span style={{ fontSize: 14, color: C.cream }}>Vibration</span>
                    <PixelSwitch on={vibrateOn} label="Vibration" onClick={() => {
                      const on = !vibrateOn;
                      setHapticsEnabled(on);
                      setVibrateOn(on);
                      if (on) void haptic("light"); // a little buzz says "it works"
                    }} />
                  </div>
                )}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                  <span style={{ fontSize: 14, color: C.cream }}>Sound</span>
                  <PixelSwitch on={soundOn} label="Sound" onClick={() => {
                    const on = !soundOn;
                    setSoundEnabled(on); // turning it on also wakes the sound engine (this is a tap)
                    setSoundOn(on);
                    if (on) playSound("submit");
                  }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Image frame ── */}
      {/* A thick border plus a hard shadow offset down-right makes the image
          look like a screen set into the cabinet. No padding: the border hugs
          the canvas directly. */}
      {/* Border, background and shadow come from .px-frame in globals.css, not
          inline, because inline styles would beat the Snow day candy-cane rule. */}
      <div
        onClick={() => imgReady && setIsExpanded(true)}
        className="px-frame"
        style={{ cursor: imgReady ? "zoom-in" : "default" }}
      >
        <canvas ref={canvasRef} width={300} height={300} style={{ width: "var(--px-canvas)", height: "var(--px-canvas)", display: "block", imageRendering: "pixelated" }} />

        {/* Resolution tag: shows how many blocks across the image is right now */}
        <div style={{
          position: "absolute", top: 6, left: 6,
          background: C.accent, color: C.onAccent,
          border: `2px solid ${C.line}`,
          fontFamily: "var(--font-display), monospace",
          fontSize: 13, lineHeight: 1, padding: "3px 6px",
        }}>
          {!imgReady ? "LOADING" : revealed ? "FULL" : `${res}x${res}`}
        </div>

        {/* The end-of-game moment, once the picture lands at full resolution.
            Both are overlays (absolute, pointer-events: none): nothing moves. */}
        {landing === "won" && <PixelBurst />}
        {landing === "lost" && <div className="px-loss-tint" aria-hidden="true" />}

        {/* Enlarge button. Tapping anywhere on the image does the same thing,
            but a visible button tells touch users it's possible (there's no
            hover cursor on a phone) and gives keyboard users something to Tab to. */}
        {imgReady && (
          <button
            className="px-icon-btn"
            aria-label="Enlarge image"
            title="Enlarge image"
            onClick={(e) => { e.stopPropagation(); setIsExpanded(true); }}
            style={{ position: "absolute", bottom: 6, right: 6 }}
          >
            <PixelArt rows={ICON_ENLARGE} size={18} />
          </button>
        )}
      </div>

      {/* ── Fullscreen modal ── */}
      {isExpanded && (
        <div onClick={() => setIsExpanded(false)} style={{ position: "fixed", inset: 0, background: "rgba(5,8,40,.88)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 100, animation: "overlayIn .15s ease" }}>
          <div onClick={(e) => e.stopPropagation()} style={{ position: "relative", animation: "modalIn .2s ease both", border: `6px solid ${C.line}`, boxShadow: `10px 10px 0 ${C.shadow}` }}>
            <canvas ref={modalCanvasRef} width={600} height={600} style={{ width: "min(84vw, 78vh)", height: "min(84vw, 78vh)", imageRendering: "pixelated", display: "block" }} />
            <button className="px-icon-btn" onClick={() => setIsExpanded(false)} aria-label="Close" style={{ position: "absolute", top: -22, right: -22 }}>
              <PixelArt rows={ICON_CLOSE} size={16} />
            </button>
          </div>
        </div>
      )}

      {/* ── Hearts: one per guess. Each miss empties a heart. ── */}
      {(() => {
        // A heart is a life: only a miss or a skip costs one. Counting every
        // guess (guessesMade) also took a heart for the winning guess, so
        // solving on guess 2 showed 3 hearts instead of 4.
        const misses = guesses.filter((g) => !g.correct).length;
        const left = status === "lost" ? 0 : MAX_GUESSES - misses;
        const label = status === "won" ? "SOLVED"
          : status === "lost" ? "OUT OF GUESSES"
          : `${left} ${left === 1 ? "guess" : "guesses"} left`;
        // The heart just used up by a miss or skip breaks apart. Hearts empty
        // from the right, so that's the one at index `left`.
        const latest = guesses[guessesMade - 1];
        const justMissed = !!latest && !latest.correct && guessesMade > rowsAtLoadRef.current && !reducedMotion;
        return <Hearts left={left} total={MAX_GUESSES} label={label} breakIndex={justMissed ? left : null}
          style={{ marginTop: "calc(var(--px-meter-mt) + 10px)" }} />;
      })()}

      {/* ── Guess rows ── */}
      <div style={{ display: "flex", flexDirection: "column", gap: "var(--px-rows-gap)", margin: "var(--px-rows-m)", width: 316 }}>
        {rows.map((g, i) => {
          // The next empty row is where the current guess will land. It gets
          // the bright "active" border, so the eye connects the input box to
          // its slot.
          const isNextRow = status === "playing" && !g && i === guessesMade;
          const borderColor = g?.correct ? C.green : isNextRow ? C.active : C.line;

          // The row the player JUST filled in (not one restored from a saved
          // game). It keeps its animation until the next guess, so re-renders
          // in between can't cut it short or replay it.
          const isFresh = !!g && i === guessesMade - 1 && i >= rowsAtLoadRef.current;
          // A miss shakes its own row. Skipping isn't a mistake, so a skip
          // pops in quietly, as does a hit.
          const rowAnimation = !g || !isFresh ? "none"
            : g.correct || g.skipped ? "pop .32s cubic-bezier(0.175,0.885,0.32,1.275) both"
            : "shk 300ms ease";

          return (
            <div
              key={i}
              // The win flash is drawn by this class in globals.css.
              className={isFresh && g?.correct && landing === "won" ? "px-row-flash" : undefined}
              style={{
                display: "flex", alignItems: "center", gap: 10,
                padding: "var(--px-row-py) 10px",
                background: C.ink2,
                border: `3px solid ${borderColor}`,
                fontFamily: "var(--font-display), monospace",
                opacity: g || isNextRow ? 1 : 0.55,
                animation: rowAnimation,
              }}
            >
              <span style={{ color: C.creamDim, fontSize: 13, width: 12 }}>{i + 1}</span>
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", color: g?.skipped ? C.creamDim : C.cream, display: "flex", alignItems: "center", minHeight: 18 }}>
                {/* No cursor here: the only blinking cursor is the real one in the
                    text box below, where the typing actually happens. The bright
                    border alone marks which row the guess will land in. */}
                {g ? (g.skipped ? "skipped" : g.text) : null}
              </span>
              {/* px-stamp: the new row's tag thumps down like a rubber stamp. */}
              {g && (g.correct
                ? <span style={{ ...TAG_STYLE, background: C.green, color: C.onGreen }}>HIT</span>
                : g.skipped
                ? <span className={isFresh ? "px-stamp" : undefined} style={{ ...TAG_STYLE, background: C.ink, color: C.creamDim }}>SKIP</span>
                : <span className={isFresh ? "px-stamp" : undefined} style={TAG_STYLE}>MISS</span>)}
            </div>
          );
        })}
      </div>

      {/* ── Input or end-game ── */}
      {status === "playing" ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--px-input-gap)", width: 316 }}>
          {/* Text box and GUESS button side by side. alignItems "stretch" makes
              the button exactly as tall as the box without hard-coding a height. */}
          <div style={{ position: "relative", display: "flex", alignItems: "stretch", gap: 8, animation: shake ? "shk 300ms ease" : "none" }}>
            <input
              ref={inputRef}
              // Labels the keyboard's return key "go" — a second way to guess
              // while the keyboard is covering the GUESS button.
              enterKeyHint="go"
              value={input}
              onChange={handleInputChange}
              onKeyDown={(e) => e.key === "Enter" && submit()}
              onFocus={() => { setInputFocused(true); placeInputAboveKeyboard(); }}
              onBlur={() => { setInputFocused(false); setTimeout(() => setSuggestions([]), 150); }}
              placeholder="type your guess"
              disabled={isSubmitting}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              style={{
                flex: 1,
                minWidth: 0, // lets the box shrink instead of pushing GUESS off the edge
                background: C.ink2,
                // The border brightens on focus, and the shared focus ring from
                // globals.css (input:focus-visible) draws around it too. In light
                // mode navy → cobalt alone is too subtle to rely on.
                border: `3px solid ${inputFocused ? C.active : C.line}`,
                borderRadius: 0,
                padding: "var(--px-input-py) 12px",
                color: C.cream,
                fontFamily: "var(--font-body), sans-serif",
                // 16px is the magic number: iPhone browsers auto-zoom into any
                // text box smaller than 16px when you tap it, and the zoomed
                // page then slides left/right under your thumb.
                fontSize: 16,
                opacity: isSubmitting ? 0.6 : 1,
                transition: "border-color .15s ease",
              }}
            />
            <button className="pxbtn px-accent" onClick={submit} disabled={isSubmitting}
              style={{ padding: "0 16px", fontWeight: 700, fontFamily: "var(--font-display), monospace", fontSize: 16, cursor: isSubmitting ? "wait" : "pointer", opacity: isSubmitting ? 0.7 : 1 }}>
              {isSubmitting ? "…" : "GUESS"}
            </button>
            {suggestions.length > 0 && (
              <div role="listbox" className={dropUp ? "px-sugg-up" : undefined} style={{
                position: "absolute", left: 0, right: 0, zIndex: 10,
                // Opening upward sits the list over the guess rows instead of
                // under the keyboard (see placeSuggestions).
                ...(dropUp ? { bottom: "calc(100% + 4px)" } : { top: "calc(100% + 4px)" }),
                // Upward, the list is flipped so the best match sits right next
                // to the box, where your thumb already is.
                display: "flex", flexDirection: dropUp ? "column-reverse" : "column",
                background: C.ink2, border: `3px solid ${C.line}`,
                borderRadius: 0, overflow: "hidden",
                boxShadow: `6px 6px 0 ${C.shadow}`,
                animation: `${dropUp ? "riseIn" : "dropIn"} .14s ease`,
                maxHeight: listMaxH, overflowY: "auto",
              }}>
                {suggestions.map((s) => (
                  <div
                    key={s}
                    role="option"
                    aria-selected={false}
                    className="px-suggestion"
                    // Cancelling the press stops the box losing focus before the
                    // tap lands. That used to race a 150ms timer that cleared the
                    // list, so on touch screens taps sometimes missed. The pick
                    // itself happens on click, so scrolling the list never selects.
                    onPointerDown={(e) => e.preventDefault()}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => selectSuggestion(s)}
                  >
                    {s}
                  </div>
                ))}
              </div>
            )}
          </div>
          {dictError && (
            <p style={{ margin: "0", fontSize: 12, color: C.coral, textAlign: "center", letterSpacing: "0.5px" }}>
              Not in the answer list — pick from the suggestions.
            </p>
          )}
          {/* SKIP costs a guess, so it is a quiet underlined link rather than a
              button that competes with GUESS. alignSelf keeps its tap area to
              the word instead of the full width. */}
          <button onClick={skip}
            style={{ alignSelf: "center", marginTop: 4, background: "none", border: "none", padding: "var(--px-skip-py) 12px", color: C.creamDim, textDecoration: "underline", textUnderlineOffset: 3, fontFamily: "var(--font-display), monospace", fontSize: 12, letterSpacing: "1px", cursor: "pointer" }}>
            SKIP
          </button>
        </div>
      ) : (
        <div style={{ textAlign: "center", width: 316 }}>
          {(() => {
            const { text, tone } = resultMessage(progress);
            const color = TONE_COLOR[tone];
            return (
              <p style={{ fontFamily: "var(--font-display), monospace", fontWeight: 800, fontSize: 28, margin: "0 0 4px", color }}>
                {text}
              </p>
            );
          })()}
          <p style={{ margin: "0 0 16px", fontSize: 14, color: C.creamDim }}>
            {revealedAnswer
              ? <>it was <b style={{ color: C.cream, textTransform: "uppercase" }}>{revealedAnswer}</b></>
              : "fetching answer…"}
          </p>
          <button className="pxbtn px-accent" onClick={shareGrid}
            style={{ padding: "11px 0", width: "100%", fontWeight: 700, fontFamily: "var(--font-display), monospace", fontSize: 16, cursor: "pointer" }}>
            {/* Always "share" — that's the intent. Copying is just how it's done on a
    desktop, and the COPIED confirmation says so after the fact. */}
{copied ? "COPIED ✓" : "SHARE RESULT"}
          </button>
          {isYesterdaysPuzzle ? (
            <button className="pxbtn px-panel-btn" onClick={switchToToday}
              style={{ marginTop: 20, padding: "11px 0", fontWeight: 700, fontFamily: "var(--font-display), monospace", fontSize: 14, cursor: "pointer", width: "100%" }}>
              Play today&apos;s puzzle →
            </button>
          ) : (
            <>
              {/* Finished today's and yesterday's is still going spare — let them
                  keep playing. Offered here even if they declined it before
                  today's game: "not now" is not "never", and the moment people
                  actually want more is right after a win. */}
              {yesterdayUnfinished && (
                <button className="pxbtn px-panel-btn" onClick={switchToYesterday}
                  style={{ marginTop: 20, padding: "11px 0", fontWeight: 700, fontFamily: "var(--font-display), monospace", fontSize: 14, cursor: "pointer", width: "100%" }}>
                  {yesterdaySoFar > 0
                    ? `Resume yesterday's (${yesterdaySoFar}/${MAX_GUESSES}) →`
                    : "Play yesterday's puzzle →"}
                </button>
              )}
              <div style={{ marginTop: 24, display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
                <p style={{ fontSize: 10, color: C.creamDim, letterSpacing: "2px", margin: 0 }}>
                  NEXT PICXLE IN
                </p>
                <p style={{ fontFamily: "var(--font-body), sans-serif", fontSize: 28, fontWeight: 700, color: C.cream, margin: 0, letterSpacing: "4px", lineHeight: 1 }}>
                  {countdown}
                </p>
              </div>
            </>
          )}

          {stats && (
            <button className="pxbtn px-panel-btn" onClick={() => setStatsOpen(true)}
              style={{ marginTop: 20, padding: "11px 0", fontWeight: 700, fontFamily: "var(--font-display), monospace", fontSize: 14, cursor: "pointer", width: "100%" }}>
              STATS
            </button>
          )}
        </div>
      )}
    </div>
  );
}
