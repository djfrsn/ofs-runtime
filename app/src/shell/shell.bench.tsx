import { Link } from "../kit/link.tsx";
import type { BenchState } from "../workbench/bench.tsx";
import { SEEDS } from "./seed.ts";

/** The frame is a whole page, so each state is a page of its own and the section leads to it. */
export const SHELL_STATES: readonly BenchState[] = [...SEEDS].map(
  ([id, { name }]) => ({
    name,
    draw: () => (
      <Link
        text={`Open “${name}”`}
        to={{ kind: "inside", path: `/workbench/shell?state=${id}` }}
      />
    ),
  }),
);
