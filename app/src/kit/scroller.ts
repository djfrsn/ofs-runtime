/** The part of the page that scrolls and has the element in it. */
export function scrollerOf(element: HTMLElement): Element | null {
  for (let at = element.parentElement; at !== null; at = at.parentElement)
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return document.scrollingElement;
}

/**
 * Brings an element to the start of what scrolls and has it in it. That stands in the page area,
 * which stays at its own start: what is over the scrolled part is not pushed out of sight.
 */
export function toStart(element: HTMLElement): void {
  element.scrollIntoView({ block: "start" });
  const around = scrollerOf(element);
  if (around instanceof HTMLElement && around !== document.scrollingElement)
    scrollerOf(around)?.scrollTo({ top: 0, behavior: "instant" });
}
