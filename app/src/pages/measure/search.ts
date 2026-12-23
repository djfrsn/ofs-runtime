/**
 * What the Scorers and the Benchmarks pages share of the address: what it asks after its path
 * (`?scorer=<slug>`, `?suite=<slug>`, `?run=<id>`), and the factory it is of.
 */
import { useMemo, useSyncExternalStore } from "react";
import { type PageId, pageAddress, readAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";

/** Stands for the control room's own origin while an address is read. */
const HERE = "http://control-room.invalid";

/** The search of the address, which changes without the page being drawn anew. */
export function useSearch(): URLSearchParams {
  const { addresses } = useServices();
  const search = useSyncExternalStore(
    addresses.follow,
    () => new URL(addresses.current(), HERE).search,
  );
  return useMemo(() => new URLSearchParams(search), [search]);
}

/** A page of the factory, and what is asked of it. */
export function placeOf(
  factory: string,
  page: PageId,
  asked: Readonly<Record<string, string>> = {},
) {
  const search = new URLSearchParams(asked).toString();
  const path = pageAddress(factory, page) + (search === "" ? "" : `?${search}`);
  return { kind: "inside", path } as const;
}

/** In pixels: under it, what stands side by side has half the columns. */
const NARROW = 900;

const isNarrow = () => window.innerWidth < NARROW;

function onResize(changed: () => void) {
  window.addEventListener("resize", changed);
  return () => window.removeEventListener("resize", changed);
}

export const useNarrow = () => useSyncExternalStore(onResize, isNarrow);

/** The factory the address is of, for what stands beside the page's title; "" when it names none. */
export function useFactory(): string {
  const { addresses } = useServices();
  const path = useSyncExternalStore(addresses.follow, addresses.current);
  const place = readAddress(path);
  return place.kind === "start" ? "" : (place.factory ?? "");
}

/** Goes to a page of the factory with something asked of it. */
export function useGo() {
  const { addresses } = useServices();
  return (
    factory: string,
    page: PageId,
    asked: Readonly<Record<string, string>>,
  ) => addresses.go(placeOf(factory, page, asked).path);
}
