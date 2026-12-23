import { Link } from "../kit/link.tsx";
import { STATES } from "../setup/seed.ts";
import type { BenchSection } from "../workbench/bench.tsx";

/** The states of the first-run pages, as links: each fills a window of its own. */
export const SECTIONS: readonly BenchSection[] = [
  {
    id: "first-run",
    title: "First run",
    on: ["window"],
    states: [...STATES].map(([id, { name }]) => ({
      name,
      draw: () => (
        <Link
          text={name}
          to={{ kind: "inside", path: `/workbench/setup?state=${id}` }}
        />
      ),
    })),
  },
];
