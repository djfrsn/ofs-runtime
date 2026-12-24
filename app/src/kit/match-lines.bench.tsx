import type { BenchSection } from "../workbench/bench.tsx";
import { type MatchSide, MatchSides } from "./match-lines.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const added = (...lines: string[]) =>
  lines.map((text, at) => ({ at, kind: "added" as const, text }));

const ONE: MatchSide = {
  title: "In this task, not on main",
  about: "Work main would lose if you say yes",
  count: 1,
  files: [
    {
      name: "src/search/index-job.ts",
      path: "src/search/index-job.ts",
      lines: added("const MAX_PAGES = 500;"),
    },
  ],
  none: "Nothing: every line is there.",
};

const MANY: MatchSide = {
  title: "On main, not in this task",
  about: "Changes someone made beyond the task",
  count: 8,
  files: [
    {
      name: "src/search/index-job.ts",
      path: "src/search/index-job.ts",
      lines: [
        ...added("const MAX_PAGES = 400;"),
        { at: 1, kind: "removed", text: "const MAX_PAGES = 100;" },
      ],
    },
    {
      name: "src/search/index-job.test.ts",
      path: "src/search/index-job.test.ts",
      lines: added(
        'it("stops after the last page", () => {',
        "  const job = startIndexJob({ pages: 401 });",
        "  job.runToEnd();",
        "  expect(job.pagesRead).toBe(400);",
        "});",
        "",
      ),
    },
  ],
  none: "Nothing.",
};

const NONE: MatchSide = {
  ...MANY,
  count: 0,
  files: [],
};

const LONGEST: MatchSide = {
  title: UNBROKEN,
  about: LONG,
  count: 1932,
  least: true,
  files: [
    {
      name: UNBROKEN,
      path: `${UNBROKEN}.ts`,
      lines: added(`const ${UNBROKEN} = "${LONG}";`),
      note: "40 more lines, not kept with the match.",
    },
  ],
  note: "29 more files differ, not kept with the match.",
  none: "Nothing.",
};

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "match-lines",
    title: "Lines that differ",
    states: [
      { name: "two lists", draw: () => <MatchSides sides={[ONE, MANY]} /> },
      { name: "nothing", draw: () => <MatchSides sides={[ONE, NONE]} /> },
      { name: "narrow", draw: () => <MatchSides narrow sides={[ONE, MANY]} /> },
      { name: "long text", draw: () => <MatchSides sides={[LONGEST]} /> },
    ],
  },
];
