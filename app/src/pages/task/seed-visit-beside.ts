/**
 * What the page of a made-up visit reads beside the visit in depth: the files it changed, the
 * task's commits, its course, and the texts of its turns and checks. Every name is made up.
 */
import { z } from "zod";
import type { TaskCommitView } from "../../../../src/ui/server/api-types.ts";
import type { VisitFilesResponse } from "../../../../src/ui/server/api/file-change-types.ts";
import type { TaskVisitResponse } from "../../../../src/ui/server/api/visit-types.ts";
import { PlainText } from "../bench.ts";
import { textPath } from "./depth-reads.ts";
import { INDEX_CHANGE } from "./seed-file-changes.ts";
import type { Listed } from "./seed-visit-events.ts";

const REPOSITORY = "example-org/storefront";

/** Three files, 114 lines put in and 4 taken away, as the design has them. */
const FILES: VisitFilesResponse = {
  state: "files",
  count: 3,
  added: 114,
  removed: 4,
  files: [
    {
      repository: REPOSITORY,
      path: "src/flags.ts",
      change: "changed",
      added: 2,
      removed: 1,
    },
    {
      repository: REPOSITORY,
      path: "src/settings/Notifications.test.tsx",
      change: "added",
      added: 64,
      removed: 0,
    },
    {
      repository: REPOSITORY,
      path: "src/settings/Notifications.tsx",
      change: "changed",
      added: 48,
      removed: 3,
    },
  ],
};

const TITLES = [
  "Settings: a toggle for push notifications behind its flag",
  "Settings: the test of the toggle",
  "Settings: the lint errors of the toggle",
];

/** The commits of a visit as the task's list of them has them, with a title and their lines. */
const commitsOf = (depth: TaskVisitResponse): TaskCommitView[] =>
  depth.commits.map(({ event: _event, ...commit }, at) => ({
    ...commit,
    stage: depth.stage,
    visit: depth.visit,
    title: TITLES[at % TITLES.length] ?? "",
    size: at === 0 ? { added: 50, removed: 4 } : { added: 64, removed: 0 },
  }));

/** The files and the commits of a visit that changed some. */
export const changeAnswers = (
  id: string,
  depth: TaskVisitResponse,
): [string, object][] => {
  const asked = new URLSearchParams({
    repository: REPOSITORY,
    path: "src/flags.ts",
  });
  return [
    [`/api/task/${id}/visit/${depth.n}/files`, FILES],
    [`/api/task/${id}/commits`, { commits: commitsOf(depth) }],
    [
      `/api/task/${id}/file-change?visit=${depth.n}&${asked}`,
      { ...INDEX_CHANGE, repository: REPOSITORY, path: "src/flags.ts" },
    ],
  ];
};

const Ref = z.object({ preview: z.string() });

/** The texts that events carry by reference, each as long as the event shows of it. */
export const textAnswers = (
  id: string,
  events: readonly Listed[],
): [string, object][] =>
  events.flatMap((event) =>
    Object.entries(event.payload).flatMap(([name, value]) => {
      const text = Ref.safeParse(value).data;
      if (text === undefined) return [];
      const path = textPath(id, event.id, `payload.${name}`);
      return [[path, new PlainText(text.preview)] satisfies [string, object]];
    }),
  );
