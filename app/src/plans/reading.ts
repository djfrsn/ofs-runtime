/**
 * Keeps what a person reads where it is, while the text around it changes. Of everything with
 * `data-reads` that is in sight, the first that is still there after a change is put back to the
 * height it had. A browser does so by itself in some cases only, and one not at all.
 */
import { type RefObject, useLayoutEffect, useRef } from "react";

interface Seen {
  readonly node: Element;
  readonly top: number;
}

const inSight = (box: HTMLElement): Seen[] => {
  const { top: from, bottom: to } = box.getBoundingClientRect();
  return [...box.querySelectorAll("[data-reads]")].flatMap((node) => {
    const { top, bottom } = node.getBoundingClientRect();
    return bottom > from && top < to ? [{ node, top }] : [];
  });
};

/**
 * `text` is what stands in the element that scrolls. `of` is what is read: with another one, it is
 * read from `start`.
 */
export function useReading(
  text: RefObject<HTMLElement | null>,
  of: string,
  start = 0,
) {
  const seen = useRef<{ of: string; at: Seen[] }>({ of, at: [] });
  useLayoutEffect(() => {
    const scroller = text.current?.parentElement;
    if (scroller == null) return;
    const last = seen.current;
    if (last.of === of) {
      const still = last.at.find(({ node }) => scroller.contains(node));
      if (still !== undefined)
        scroller.scrollTop +=
          still.node.getBoundingClientRect().top - still.top;
    } else scroller.scrollTop = start;
    const look = () => {
      seen.current = { of, at: inSight(scroller) };
    };
    look();
    scroller.addEventListener("scroll", look, { passive: true });
    // Another width of the window sets the lines anew, which is no change of the text.
    window.addEventListener("resize", look);
    return () => {
      scroller.removeEventListener("scroll", look);
      window.removeEventListener("resize", look);
    };
  });
}
