import { Link } from "../kit/link.tsx";
import { BENCHES } from "../pages/benches.ts";
import {
  type BenchState,
  type Surface,
  type BenchSection,
} from "../workbench/bench.tsx";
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

const SHELL_STATES = linksTo(SEEDS);

const WINDOW: readonly Surface[] = ["window"];

/** Every page section has this place, after the frame's: among themselves they stand by id. */
const PAGES_ORDER = 430;

/** A section for each page that is built, with the states of its folder. */
const PAGE_SECTIONS = Object.entries(BENCHES).map(([page, bench]) => ({
  id: page,
  title: OWN_PAGES.find(({ id }) => id === page)?.label ?? page,
  order: PAGES_ORDER,
  states: linksTo(
    [...bench].map(([id, state]) => [pageStateId(page, id), state]),
  ),
  on: WINDOW,
}));

export const SECTIONS: readonly BenchSection[] = [
  // Not a component: the frame around every page, each state on a page of its own.
  { id: "shell", title: "Shell", order: 420, states: SHELL_STATES, on: WINDOW },
  // Each page that is built, in the frame.
  ...PAGE_SECTIONS,
];
