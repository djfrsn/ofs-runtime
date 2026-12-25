/**
 * Where the page area is scrolled to when another page is shown: at its top after a link, and after
 * Back or Forward where the reader left it. The browser does the same for a document; the area
 * scrolls by itself, so it is done here. The places are kept until the page is loaded again.
 */
import { type RefObject, useEffect, useRef, useSyncExternalStore } from "react";
import type { Addresses } from "./services.ts";

/** What a reader does to scroll by hand: from then on the place is theirs. */
const BY_HAND = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/**
 * Scrolls `area` to `top` now, or as soon as what is read has made the page high enough. It gives up
 * when the reader scrolls. What it gives stops it.
 */
function scrollBack(area: HTMLElement, top: number): () => void {
  const reached = () => {
    area.scrollTop = top;
    // A pixel less where the browser rounds.
    return area.scrollTop >= top - 1;
  };
  if (reached()) return () => undefined;
  const grows = new MutationObserver(() => {
    if (reached()) stop();
  });
  const stop = () => {
    grows.disconnect();
    for (const name of BY_HAND) window.removeEventListener(name, stop);
  };
  grows.observe(area, { childList: true, subtree: true, characterData: true });
  for (const name of BY_HAND)
    window.addEventListener(name, stop, { passive: true });
  return stop;
}

/**
 * Keeps the place of each entry of the history, and goes to it when the reader comes back. A new
 * page has the focus too, when what had it is gone with the old one.
 */
export function usePlaces(
  area: RefObject<HTMLElement | null>,
  addresses: Addresses,
  path: string,
): void {
  const entry = useSyncExternalStore(addresses.follow, addresses.entry);
  const places = useRef(new Map<string, number>());
  const before = useRef({ entry, path });
  useEffect(() => {
    let left = addresses.entry();
    // Told before anything is drawn anew: the area still stands as the reader left it.
    return addresses.follow(() => {
      const next = addresses.entry();
      if (next === left) return;
      places.current.set(left, area.current?.scrollTop ?? 0);
      left = next;
    });
  }, [addresses, area]);
  useEffect(() => {
    const was = before.current;
    before.current = { entry, path };
    if (area.current === null) return undefined;
    const moved = was.path !== path;
    if (moved && document.activeElement === document.body)
      area.current.focus({ preventScroll: true });
    const top = was.entry === entry ? undefined : places.current.get(entry);
    if (top !== undefined) return scrollBack(area.current, top);
    if (moved) area.current.scrollTo(0, 0);
    return undefined;
  }, [area, entry, path]);
}
