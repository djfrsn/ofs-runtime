/**
 * What the Scorers and the Benchmarks pages share of the address: the places a page names of its
 * own after its path (`/scorers/<slug>`, `/benchmarks/<suite>/<run>`), and how wide the window is.
 */
import { useSyncExternalStore } from "react";
import { type PageId, pageAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";

/** A place of a page of the factory: the page itself, or what it names of its own after it. */
export const placeOf = (
  factory: string,
  page: PageId,
  ...rest: readonly string[]
) => pageAddress(factory, page, ...rest);

/** In pixels: under it, what stands side by side has half the columns. */
const NARROW = 900;

const isNarrow = () => window.innerWidth < NARROW;

function onResize(changed: () => void) {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}

export const useNarrow = () => useSyncExternalStore(onResize, isNarrow);

/** Goes to a place of a page of the factory. */
export function useGo() {
  const { addresses } = useServices();
  return (factory: string, page: PageId, ...rest: readonly string[]) =>
    addresses.go(placeOf(factory, page, ...rest));
}
