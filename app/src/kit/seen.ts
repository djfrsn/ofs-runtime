/** Whether an element came in sight, for what is read only then. Once it did, it stays so. */
import { type RefObject, useEffect, useState } from "react";

/** How far outside its window it is read already, as a part of the window. */
const AHEAD = "50%";

/** `within` is the selector of the window it scrolls in. A browser that cannot say shows it all. */
export function useSeen(
  element: RefObject<Element | null>,
  within: string,
): boolean {
  const [seen, setSeen] = useState(!("IntersectionObserver" in window));
  useEffect(() => {
    if (seen || element.current === null) return;
    const watch = new IntersectionObserver(
      (entries) => {
        if (entries.some(({ isIntersecting }) => isIntersecting)) setSeen(true);
      },
      { root: element.current.closest(within), rootMargin: AHEAD },
    );
    watch.observe(element.current);
    return () => watch.disconnect();
  }, [element, seen, within]);
  return seen;
}
