/**
 * The states of New task that the server makes, each at `/workbench/shell?state=new-task/<id>`.
 * A state without a word of acting is of a server that has no acting routes: the page then says
 * that it starts no task. What a person types makes the others (a request, a file, a key that is refused):
 * `new-task.test.tsx` and `test/browser/next/new-task.test.ts` type them.
 */
import type { PageBench } from "../bench.ts";
import {
  LONG_NAMES,
  NO_REPOSITORY,
  MAY_NOT_START,
  MAY_START,
  ONE_REPOSITORY,
  SEVERAL_REPOSITORIES,
  REQUIRES_CRITERIA,
  START_REFUSED,
  STARTED,
} from "./seed.ts";

const starts = { overview: ONE_REPOSITORY, answers: MAY_START };

export const BENCH: PageBench = new Map([
  ["empty", { name: "Nothing written", overview: ONE_REPOSITORY }],
  [
    "several-repositories",
    { name: "Several repositories", overview: SEVERAL_REPOSITORIES },
  ],
  ["no-repository", { name: "No repository", overview: NO_REPOSITORY }],
  ["long-names", { name: "Long names", overview: LONG_NAMES }],
  [
    "starts",
    {
      name: "A server that starts the task",
      ...starts,
      act: { status: 200, says: STARTED },
    },
  ],
  [
    "starts-no-runner",
    {
      name: "A server that queues it with no runner alive",
      ...starts,
      act: { status: 200, says: { ...STARTED, runnerAlive: false } },
    },
  ],
  [
    "starting",
    {
      name: "A server that has not answered the start yet",
      ...starts,
      act: { status: "never" as const },
    },
  ],
  [
    "start-refused",
    {
      name: "A server that refuses the start",
      overview: ONE_REPOSITORY,
      answers: REQUIRES_CRITERIA,
      act: { status: 422, says: START_REFUSED },
    },
  ],
  [
    "read-only",
    {
      name: "A server started read-only",
      overview: ONE_REPOSITORY,
      answers: MAY_NOT_START,
    },
  ],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
