/** The made-up tasks of the list, some of them with guarantees that were checked. */
import type { GuaranteeCountsView } from "../../../../src/ui/server/api-types.ts";
import { ONE_OF_EACH } from "./seed.ts";

const COUNTS = new Map<string, GuaranteeCountsView>([
  ["t-gate", { kept: 4, broken: 2, error: 0 }],
  ["t-again", { kept: 5, broken: 1, error: 0 }],
  // Still at work, and one with an answer that is missing: neither says anything.
  ["t-run", { kept: 6, broken: 0, error: 0 }],
  ["t-review", { kept: 5, broken: 0, error: 1 }],
  ["t-done", { kept: 6, broken: 0, error: 0 }],
  ["t-failed", { kept: 0, broken: 0, error: 0 }],
]);

export const WITH_GUARANTEES = new Map(
  [...ONE_OF_EACH].map(([path, answer]) => [
    path,
    {
      ...answer,
      tasks: answer.tasks.map((one) => ({
        ...one,
        guarantees: COUNTS.get(one.id),
      })),
    },
  ]),
);
