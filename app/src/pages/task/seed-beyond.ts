/**
 * What the made-up server says of a task beyond its record: what a message to an ended one would run
 * again, which files of its factory changed after it started, and what its failed checks printed.
 */
import type { TaskFactoryChangeResponse } from "../../../../src/ui/server/api/factory-change-types.ts";
import type { ReopenView } from "../../../../src/ui/server/api/thread-types.ts";
import { PlainText } from "../bench.ts";
import { textPath } from "./depth-reads.ts";
import { factoryChangePath } from "./factory-changed.tsx";
import { reopenPath } from "./reopen-reads.ts";
import type { TaskDetailView } from "./seed-types.ts";

const WORKER = `# Implementer

You change the code as the plan says.

## Working agreement

- Keep the change small.
- Run the tests of what you changed.
- Say what you did not do.
`;

const FACTORY = `name: storefront
defaults:
  maxAttempts: 2
blueprint:
  review:
    maxVisits: 4
`;

const CHANGE: TaskFactoryChangeResponse = {
  files: [
    {
      path: "factory.yaml",
      kind: "changed",
      before: FACTORY,
      after: FACTORY.replace("maxVisits: 4", "maxVisits: 5"),
    },
    {
      path: "workers/implementer/worker.md",
      kind: "changed",
      before: WORKER,
      after: WORKER.replace(
        "- Run the tests of what you changed.\n",
        "- Run the tests of what you changed, and no others.\n- Write a test for each behaviour.\n",
      ),
    },
    { path: "workers/reviewer/scripts/count.sh", kind: "removed" },
  ],
};

/** The round begins where the work was made, or else at the last worker's stage, and runs all after it. */
function reopened(view: TaskDetailView, worker?: string): ReopenView {
  const { stageVisits, answeredGates = [] } = view;
  const made = stageVisits.findLast((one) =>
    worker === undefined ? one.stage === "implement" : one.worker === worker,
  );
  const from = made ?? stageVisits.findLast((one) => one.worker !== undefined);
  const stage = from?.stage ?? "implement";
  const names = [...new Set(stageVisits.map((one) => one.stage))];
  return {
    stage,
    worker: from?.worker ?? "implement-worker",
    visit: 1,
    maxVisits: 3,
    runsAgain: names
      .slice(names.indexOf(stage))
      .flatMap((name) => [
        { name, kind: "stage" as const },
        ...answeredGates
          .filter((gate) => gate.stage === name)
          .map(({ gate }) => ({ name: gate, kind: "gate" as const })),
      ]),
    kept: {},
  };
}

const PRINTED = `> storefront@2.4.0 test
> vitest test/index

 FAIL  test/index/build.test.ts > the old index answers until the new one is whole
AssertionError: expected 'index-2026-03-04.db' to be 'index-2026-03-05.db'

 Test Files  1 failed | 6 passed (7)
      Tests  1 failed | 41 passed (42)
process exited with code 1
`;

/** The answers to what the page asks of `view` after its record. */
export function beyondOf(view: TaskDetailView): (readonly [string, object])[] {
  const { id, status, factoryNow, stageVisits } = view;
  const printed = stageVisits
    .flatMap(({ attempts = [] }) => attempts)
    .flatMap(({ check }) => (check?.event === undefined ? [] : [check.event]));
  const workers = new Set(stageVisits.flatMap(({ worker }) => worker ?? []));
  return [
    ...(status === "completed" || status === "failed"
      ? [
          [reopenPath(id), { reopen: reopened(view) }] as const,
          ...[...workers].map(
            (worker) =>
              [
                `${reopenPath(id)}?worker=${worker}`,
                { reopen: reopened(view, worker) },
              ] as const,
          ),
        ]
      : []),
    ...(factoryNow === undefined
      ? []
      : [[factoryChangePath(id), CHANGE] as const]),
    ...printed.map(
      (event) =>
        [
          textPath(id, event, "payload.output"),
          new PlainText(PRINTED),
        ] as const,
    ),
  ];
}
