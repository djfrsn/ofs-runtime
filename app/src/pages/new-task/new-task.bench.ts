/**
 * The states of New task that the server makes, each at `/workbench/shell?state=new-task/<id>`.
 * What a person types makes the others (a request, a file, a key that is refused):
 * `new-task.test.tsx` and `test/browser/next/new-task.test.ts` type them.
 */
import type { PageBench } from "../bench.ts";
import {
  LONG_NAMES,
  NO_REPOSITORY,
  ONE_REPOSITORY,
  SEVERAL_REPOSITORIES,
} from "./seed.ts";

export const NEW_TASK_BENCH: PageBench = new Map([
  ["empty", { name: "Nothing written", overview: ONE_REPOSITORY }],
  [
    "several-repositories",
    { name: "Several repositories", overview: SEVERAL_REPOSITORIES },
  ],
  ["no-repository", { name: "No repository", overview: NO_REPOSITORY }],
  ["long-names", { name: "Long names", overview: LONG_NAMES }],
  ["loading", { name: "Loading", server: "not yet" }],
  ["unavailable", { name: "Unavailable", server: "no" }],
]);
