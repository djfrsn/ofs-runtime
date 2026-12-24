/** Made-up answers for the commits of a task and the files it changed. Every name is made up. */
import type { TaskCommitView } from "../../../../src/ui/server/api-types.ts";
import type { TaskPullRequestsResponse } from "../../../../src/ui/server/api/pull-requests-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { UNBROKEN } from "../../kit/samples.ts";
import type { PageState } from "../bench.ts";
import { taskPath, WAITING } from "./seed.ts";
import {
  DELIVERED,
  delivered,
  REPO,
  REVIEWED,
  state,
  TESTED,
} from "./seed-course-parts.ts";
import { changing } from "./seed-pulls.ts";
import type { TaskDetailView } from "./seed-types.ts";

const FORGE = `https://github.com/${REPO}/commit/`;

const commit = (
  id: string,
  from: number,
  paths: string[],
  other: Partial<TaskCommitView> = {},
): TaskCommitView => ({
  repository: REPO,
  commit: id,
  stage: "implement",
  visit: 1,
  at: minutesAgo(from),
  paths,
  pathCount: paths.length,
  ...other,
});

/** The commit once it was pushed: it has an address on its forge. */
const pushed = (made: TaskCommitView): TaskCommitView => ({
  ...made,
  url: FORGE + made.commit,
});

const FIRST = commit("4a1c07be2a4f5d6e7f8091a2b3c4d5e6f7081920", 33, [
  "src/search/index.ts",
  "src/search/swap.ts",
  "test/search/swap.test.ts",
]);

/** More files than an event lists, and not on the forge yet. */
const WIDE = commit(
  "9be27d10c93a62f5e4d3c2b1a09f8e7d6c5b4a39",
  14,
  Array.from({ length: 50 }, (_, at) => `src/catalogue/part-${at + 1}.ts`),
  { visit: 2, pathCount: 63 },
);

const COMMITS = [
  pushed(FIRST),
  pushed(
    commit("7c2e9a1f00aa12b3c4d5e6f708192a3b4c5d6e7f", 12, [
      "src/search/swap.ts",
      "docs/search.md",
    ]),
  ),
];

/** As the design has it: five files, 142 lines put in and 18 taken away. */
const CHANGES = {
  files: 5,
  added: 142,
  removed: 18,
  list: [
    { path: "src/search/index.ts", added: 9, removed: 1 },
    { path: "src/search/swap.ts", added: 58, removed: 0 },
    { path: "src/search/night.ts", added: 31, removed: 17 },
    { path: "test/search/swap.test.ts", added: 40, removed: 0 },
    { path: "docs/search.md", added: 4, removed: 0 },
  ],
};

const LONG_PATH = `src/${UNBROKEN}/${UNBROKEN}.ts`;

function one(
  id: string,
  name: string,
  has: {
    readonly task?: TaskDetailView;
    readonly view: "commits" | "files";
    readonly commits: readonly TaskCommitView[];
    readonly pulls?: TaskPullRequestsResponse;
  },
): readonly [string, PageState] {
  const view = has.task ?? DELIVERED;
  const drawn = state(
    name,
    view,
    view === DELIVERED
      ? [undefined, TESTED, REVIEWED, delivered(DELIVERED.id, 11)]
      : [],
    has.pulls,
  );
  return [
    id,
    {
      ...drawn,
      at: `${drawn.at ?? ""}?view=${has.view}`,
      answers: new Map<string, object>([
        ...(drawn.answers ?? []),
        [`${taskPath(view.id)}/commits`, { commits: has.commits }],
      ]),
    },
  ];
}

/** Each state with its id in the address of the workbench. */
export const CHANGE_STATES: readonly (readonly [string, PageState])[] = [
  one("changes-commits", "Changes: the task's commits", {
    view: "commits",
    commits: COMMITS,
    pulls: changing(CHANGES),
  }),
  one("changes-files", "Changes: the files, as the pull request has them", {
    view: "files",
    commits: COMMITS,
    pulls: changing(CHANGES),
  }),
  one(
    "changes-files-more",
    "Changes: more files than the forge lists, and long names",
    {
      view: "files",
      commits: COMMITS,
      pulls: changing({
        files: 1320,
        added: 104_566,
        removed: 98_211,
        list: [
          { path: LONG_PATH, added: 20_456, removed: 19_822 },
          ...CHANGES.list,
        ],
      }),
    },
  ),
  one(
    "changes-files-log",
    "Changes: the files of a task without a pull request",
    {
      task: { ...WAITING, id: "t-chg1" },
      view: "files",
      commits: [FIRST, WIDE],
    },
  ),
  one("changes-commits-log", "Changes: commits that are not on a forge", {
    task: { ...WAITING, id: "t-chg2" },
    view: "commits",
    commits: [
      FIRST,
      WIDE,
      commit(UNBROKEN, 9, [LONG_PATH], { stage: UNBROKEN, visit: 12 }),
    ],
  }),
  one("changes-none", "Changes: a task that has committed nothing", {
    task: { ...WAITING, id: "t-chg3" },
    view: "commits",
    commits: [],
  }),
];
