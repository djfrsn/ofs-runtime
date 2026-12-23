/**
 * The names of the suites the page has read, for the top bar: its step for a suite is written
 * before the page is drawn, from the address alone, which has the suite's folder and not its name.
 * The page notes the names when the answer comes and has the top bar written again.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { PageModule } from "../registry.ts";

const NAMES = new Map<string, string>();
const keyOf = (factory: string, slug: string) => `${factory}/${slug}`;

/** The suite's name where it is known; its folder until then. */
export const suiteName = (factory: string, slug: string): string =>
  NAMES.get(keyOf(factory, slug)) ?? slug;

/** Notes the names of these suites; the frame reads its steps again when one is new. */
export function useSuiteNames(
  factory: string,
  suites: readonly { readonly slug: string; readonly name: string }[],
): void {
  const client = useQueryClient();
  useEffect(() => {
    let changed = false;
    for (const { slug, name } of suites) {
      if (name === "" || NAMES.get(keyOf(factory, slug)) === name) continue;
      NAMES.set(keyOf(factory, slug), name);
      changed = true;
    }
    // The frame holds the page's module under this key: a new object there has it drawn again.
    if (changed)
      client.setQueryData(
        ["page", "benchmarks"],
        (held: PageModule | undefined) =>
          held === undefined ? undefined : { ...held, named: NAMES.size },
      );
  }, [client, factory, suites]);
}
