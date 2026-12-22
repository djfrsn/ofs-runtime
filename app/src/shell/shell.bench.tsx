import { Link } from "../kit/link.tsx";
import * as benches from "../pages/benches.ts";
import type { BenchState, Surface } from "../workbench/bench.tsx";
import { OWN_PAGES } from "./navigation.ts";
import { pageStateId, SEEDS } from "./seed.ts";

/** The frame is a whole page, so each state is a page of its own and the section leads to it. */
const linksTo = (
  states: Iterable<[id: string, state: { readonly name: string }]>,
): readonly BenchState[] =>
  [...states].map(([id, { name }]) => ({
    name,
    draw: () => (
      <Link
        text={`Open “${name}”`}
        to={{ kind: "inside", path: `/workbench/shell?state=${id}` }}
      />
    ),
  }));

export const SHELL_STATES = linksTo(SEEDS);

const WINDOW: readonly Surface[] = ["window"];

/** A section for each page that is built, with the states of its folder. */
export const PAGE_SECTIONS = Object.entries(benches).map(([page, bench]) => ({
  id: page,
  title: OWN_PAGES.find(({ id }) => id === page)?.label ?? page,
  states: linksTo(
    [...bench].map(([id, state]) => [pageStateId(page, id), state]),
  ),
  on: WINDOW,
}));
