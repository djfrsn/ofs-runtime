/** Made-up answers for a task whose branch somebody chose: a person, or an agent. Every name is made up. */
import type { TaskBranchesView } from "../../../../src/ui/server/api-types.ts";
import { made, RUNNING, task } from "./seed.ts";

const WHY = "The request continues the gift message, which is developed here";
const COMMITS = [
  { repository: "github:example-org/storefront", commit: "1a2b3c4d5e6f70" },
];

const on = (branches: TaskBranchesView) =>
  made(task("t-branch1", { ...RUNNING, id: "t-branch1", branches }));

export const BRANCH_STATES = {
  existing: on({
    from: "feature/gift-message",
    landsIn: "feature/gift-message",
    choice: { use: "existing", branch: "feature/gift-message", why: WHY },
  }),
  new: on({
    from: "feature/gift-message",
    landsIn: "feature/gift-message",
    choice: {
      use: "new",
      branch: "feature/gift-message",
      from: "main",
      commits: COMMITS,
      why: WHY,
    },
  }),
  apart: on({ from: "release/2.1", landsIn: "main" }),
  landsOnly: on({ landsIn: "main" }),
  pending: on({ choice: { use: "pending" } }),
  unknown: on({
    choice: { use: "default", problem: "the model did not answer in time" },
  }),
  notChosen: on({
    from: "main",
    landsIn: "main",
    choice: {
      use: "default",
      branch: "main",
      problem: "the model did not answer in time",
    },
  }),
} as const;
