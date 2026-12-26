/** Made-up lines of the files a task changed, one file for each thing a row can open to. */
import type {
  FileLineView,
  FilePlaceView,
  TaskFileChangeResponse,
} from "../../../../src/ui/server/api/file-change-types.ts";
import type { PullChangesView } from "../../../../src/ui/server/api/pull-requests-types.ts";
import { REPO } from "./seed-course-parts.ts";

type Change = "changed" | "added" | "removed" | "renamed";
type Counts = readonly [added: number, removed: number];

const compared = (path: string, change: Change, [added, removed]: Counts) => ({
  repository: REPO,
  path,
  change,
  base: "0".repeat(40),
  head: "e".repeat(40),
  added,
  removed,
});

/** The lines of a place, each after its mark, numbered from `before` and `after`. */
function place(
  [before, after]: readonly [number, number],
  rows: readonly string[],
  other: Omit<FilePlaceView, "lines"> = {},
): FilePlaceView {
  let old = before;
  let now = after;
  const lines = rows.map((row): FileLineView => {
    const text = row.slice(1);
    if (row.startsWith("-")) return { kind: "removed", before: old++, text };
    if (row.startsWith("+")) return { kind: "added", after: now++, text };
    return { kind: "same", before: old++, after: now++, text };
  });
  return { ...other, lines };
}

const INDEX = place(
  [38, 38],
  [
    " export function openIndex(name: string) {",
    "-  const at = indexes.get(name);",
    "+  // Two indexes can have the same name for a moment: the whole one is read.",
    "+  const at = newest(indexes.get(name)?.filter(isWhole));",
    "   if (at === undefined) throw new Error(`no index ${name}`);",
    "   return at;",
  ],
  { in: "openIndex(name)" },
);

const SWAP = [
  "import { rename } from 'node:fs/promises';",
  "import { openIndex } from './index.ts';",
  "",
  "/** Puts the index that was built in the place of the one that is read. */",
  "export async function swap(built: string, read: string) {",
  "  await openIndex(built).close();",
  "  await rename(built, read);",
  "}",
];

/** Forty lines of a list of names, which nobody would read to the end. */
const NAMES = Array.from({ length: 40 }, (_, at) => `+  "part-${at + 9}",`);

const BEGIN = place(
  [0, 1],
  SWAP.map((line) => `+${line}`),
);
const MIDDLE = place([0, 9], ["+", "+export const PARTS = [", ...NAMES], {
  continues: true,
});
const END = place([0, 51], ["+];", "+", "+export default PARTS;"], {
  continues: true,
});

const OLD = ["export const days = 7;", "", "export const old = () => days;"];

/** One changed place, for a page that shows the change of a single visit. */
export const INDEX_CHANGE: TaskFileChangeResponse = {
  state: "lines",
  ...compared("src/search/index.ts", "changed", [2, 1]),
  places: [INDEX],
};

const answers: readonly (readonly [string, TaskFileChangeResponse, number?])[] =
  [
    ["src/search/index.ts", INDEX_CHANGE],
    // Three parts: the second one is asked for from the eighth line on, the third from the fiftieth.
    [
      "src/search/swap.ts",
      {
        state: "lines",
        ...compared("src/search/swap.ts", "added", [53, 0]),
        places: [BEGIN],
        rest: { lines: 45, places: 1, from: 8 },
      },
    ],
    [
      "src/search/swap.ts",
      {
        state: "lines",
        ...compared("src/search/swap.ts", "added", [53, 0]),
        places: [MIDDLE],
        rest: { lines: 3, places: 1, from: 50 },
      },
      8,
    ],
    [
      "src/search/swap.ts",
      {
        state: "lines",
        ...compared("src/search/swap.ts", "added", [53, 0]),
        places: [END],
      },
      50,
    ],
    [
      "src/search/weekly.ts",
      {
        state: "lines",
        ...compared("src/search/weekly.ts", "removed", [0, OLD.length]),
        places: [
          place(
            [1, 0],
            OLD.map((line) => `-${line}`),
          ),
        ],
      },
    ],
    [
      "docs/search.png",
      {
        state: "binary",
        ...compared("docs/search.png", "changed", [0, 0]),
        bytes: { before: 24_576, after: 31_744 },
      },
    ],
    [
      "src/search/words.ts",
      {
        state: "lines",
        ...compared("src/search/words.ts", "renamed", [0, 0]),
        from: "src/search/terms.ts",
        places: [],
      },
    ],
    [
      "src/search/night.ts",
      {
        state: "gone",
        why: "The commits of this change are not on this machine any more, so its lines cannot be shown.",
      },
    ],
    [
      "data/names.json",
      {
        state: "too-large",
        ...compared("data/names.json", "changed", [90_112, 88_004]),
        why: "This change is too large to be shown here.",
      },
    ],
  ];

/** Each answer by the search it is asked with. */
export const FILE_CHANGES: ReadonlyMap<string, TaskFileChangeResponse> =
  new Map(
    answers.map(([path, answer, from]) => [
      String(
        new URLSearchParams({
          repository: REPO,
          path,
          ...(from !== undefined && { from: String(from) }),
        }),
      ),
      answer,
    ]),
  );

/** A pull request with a file of each kind; of the last one the server knows nothing. */
export const KINDS: PullChangesView = {
  files: 8,
  added: 90_198,
  removed: 88_025,
  list: [
    { path: "src/search/index.ts", added: 2, removed: 1, change: "changed" },
    { path: "src/search/swap.ts", added: 53, removed: 0, change: "added" },
    { path: "src/search/weekly.ts", added: 0, removed: 3, change: "removed" },
    { path: "docs/search.png", added: 0, removed: 0, change: "changed" },
    { path: "src/search/words.ts", added: 0, removed: 0, change: "renamed" },
    { path: "src/search/night.ts", added: 31, removed: 17, change: "changed" },
    {
      path: "data/names.json",
      added: 90_112,
      removed: 88_004,
      change: "changed",
    },
    { path: "docs/search.md", added: 0, removed: 0 },
  ],
};
