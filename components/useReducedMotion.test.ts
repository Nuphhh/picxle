// @vitest-environment jsdom
// jsdom has no real matchMedia, so each test installs a fake one whose
// answer we can flip by hand, standing in for the player changing the
// setting in their phone's accessibility menu.
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReducedMotion } from "./useReducedMotion";

function fakeMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  const mq = {
    get matches() { return matches; },
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal("matchMedia", vi.fn(() => mq));
  return {
    flip(next: boolean) { matches = next; listeners.forEach((fn) => fn()); },
    listenerCount: () => listeners.size,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("useReducedMotion", () => {
  it("reads the current setting", () => {
    fakeMatchMedia(true);
    expect(renderHook(() => useReducedMotion()).result.current).toBe(true);
  });

  it("re-renders when the setting changes", () => {
    const media = fakeMatchMedia(false);
    const { result } = renderHook(() => useReducedMotion());
    expect(result.current).toBe(false);
    act(() => media.flip(true));
    expect(result.current).toBe(true);
    act(() => media.flip(false));
    expect(result.current).toBe(false);
  });

  it("stops listening when the component goes away", () => {
    const media = fakeMatchMedia(false);
    const { unmount } = renderHook(() => useReducedMotion());
    expect(media.listenerCount()).toBe(1);
    unmount();
    expect(media.listenerCount()).toBe(0);
  });
});
