/**
 * Rule cases: a stage whose work is a command the runtime runs (`x-ofs.run`) and edges decided
 * by a stage's output (`x-ofs.when`). See docs/execution.md and docs/validation.md.
 */
import type { JsonObject } from "../../../src/model/types.js";
import type { Fixture } from "../../helpers/fixture.js";
import {
  F,
  CODE,
  DELIVER,
  STAGES,
  allRoles,
  importing,
  shared,
  type Case,
} from "./support.js";

/** A command stage's `x-ofs.run`, as a valid one is written. */
const RUN = { shell: "sh", command: "report --task" };

/** The stage waits every 30 seconds, with `limits` as the rest of its `x-ofs.run.retry`. */
function retryWith(f: Fixture, limits: JsonObject): void {
  f.set(F, [...STAGES, "wrapup", "x-ofs"], {
    run: {
      ...RUN,
      exitCodes: { 0: "success", 75: "retry" },
      retry: { intervalSeconds: 30, ...limits },
    },
  });
}

/**
 * A shared blueprint whose stage `decide` routes on its own output. A component is not an OFS
 * document and is never schema-checked, so these `x-ofs` values are checked only by the
 * resolver's own pass (`checkImportedXOfs`), which is what `first` exercises. It is the first
 * edge of the list, because the last edge of a conditional list may carry no condition
 * (322) and a mixed list is one whose earlier edges do.
 */
function component(f: Fixture, first: string): Fixture {
  return shared(f, importing("warp/routed@^1")).write(
    "../registry/blueprints/routed/blueprint.yaml",
    `version: 1.0.0
blueprint:
  worker: warp/crew/boss@^1
  start:
    to: decide
  stages:
    decide:
      worker: warp/crew/maker@^1
      prompt: Decide what happens next.
      to:
${first}
        - stage: finish
          when: The work is done.
          x-ofs:
            when: { output: status, equals: done }
    finish:
      worker: warp/crew/maker@^1
      prompt: Finish the work.
      to: end
`,
  );
}

/**
 * A condition on both edges of `triage`, so only the one under test differs: a list where some
 * edges carry a condition and others do not is a mixed list, which has its own case.
 */
function conditions(f: Fixture, first: JsonObject): void {
  f.set(F, [...STAGES, "triage", "to", 0, "x-ofs"], { when: first });
  f.set(F, [...STAGES, "triage", "to", 1, "x-ofs"], {
    when: { output: "risk", equals: "high" },
  });
}

export const COMMAND_CASES: Case[] = [
  // ----- x-ofs.run: a stage whose work is a command --------------------------------
  {
    name: "run: a command stage is valid beside an agent stage",
    base: "full",
    mutate: (f) => f.set(F, [...STAGES, "wrapup", "x-ofs"], { run: RUN }),
    expect: [],
  },
  {
    // Written to YAML and read back, so the exit codes are keys of a mapping as a factory
    // writes them, and the references are resolved against the expanded graph.
    name: "run: every field of a command stage is valid",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: {
          shell: "bash",
          command: "report --task",
          cwd: "reports",
          timeoutSeconds: 120,
          exitCodes: { 0: "success", 17: "fail" },
          env: {
            TASK: "{{task.id}}",
            BRANCH: "{{task.branch}}",
            DONE: "{{outputs.triage.result}}",
            LABEL: "nightly",
          },
        },
      }),
    expect: [],
  },
  {
    name: "run: on a stage that holds nested stages",
    base: "full",
    mutate: (f) => f.set(F, [...DELIVER, "x-ofs"], { run: RUN }),
    expect: [["x-ofs/run-on-scope-stage", F]],
  },
  {
    name: "run: next to checks",
    base: "full",
    mutate: (f) => f.set(F, [...CODE, "x-ofs", "run"], RUN),
    expect: [["x-ofs/run-with-checks", F]],
  },
  {
    name: "run: next to review",
    base: "full",
    mutate: (f) =>
      allRoles(f).set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: RUN,
        review: true,
      }),
    expect: [["x-ofs/run-with-review", F]],
  },
  {
    // The blueprint has no plan stage either, which `evidence: collect` needs anyway.
    name: "run: next to evidence",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: RUN,
        evidence: "collect",
      }),
    expect: [
      ["x-ofs/run-with-evidence", F],
      ["proof/invalid-evidence-stage", F],
    ],
  },
  {
    name: "run: next to turn limits",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: RUN,
        turn: { stallSeconds: 600 },
      }),
    expect: [["x-ofs/run-with-turn", F]],
  },
  {
    name: "run: a placeholder in the command",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { shell: "sh", command: "report {{task.id}}" },
      }),
    expect: [["x-ofs/run-placeholder-in-command", F]],
  },
  {
    name: "run: a placeholder in the folder",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { ...RUN, cwd: "{{task.id}}" },
      }),
    expect: [["x-ofs/run-placeholder-in-command", F]],
  },
  {
    name: "run: an env value that is neither a literal nor one reference",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { ...RUN, env: { TICKET: "id {{task.id}}" } },
      }),
    expect: [["x-ofs/run-invalid-env-reference", F]],
  },
  {
    name: "run: an env reference written with spaces in the braces",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { ...RUN, env: { TASK: "{{ task.id }}" } },
      }),
    expect: [["x-ofs/run-invalid-env-reference", F]],
  },
  {
    name: "run: an env entry that names a variable the runtime sets",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { ...RUN, env: { OFS_OUTPUTS_FILE: "/tmp/elsewhere.json" } },
      }),
    expect: [["x-ofs/run-reserved-env-name", F]],
  },
  {
    name: "run: an env entry that clears the agent-session marker",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { ...RUN, env: { OFS_AGENT_SESSION: "" } },
      }),
    expect: [["x-ofs/run-reserved-env-name", F]],
  },
  {
    name: "run: an env reference to a stage the blueprint does not have",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { ...RUN, env: { RISK: "{{outputs.nosuch.risk}}" } },
      }),
    expect: [["x-ofs/run-unknown-env-stage", F]],
  },
  {
    name: "run: a shell the schema does not know",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { shell: "fish", command: "report" },
      }),
    expect: [["schema/enum", F]],
  },

  // ----- x-ofs.run.retry: a command that asks to be run again later ----------------
  {
    name: "retry: a wait (every other code retries) with both limits is valid",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: {
          ...RUN,
          exitCodes: { 0: "success", default: "retry" },
          retry: { intervalSeconds: 30, maxRuns: 20, timeoutSeconds: 600 },
        },
      }),
    expect: [],
  },
  {
    name: "retry: settings without a retry in the exit-code map",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { ...RUN, retry: { intervalSeconds: 30, maxRuns: 3 } },
      }),
    expect: [["x-ofs/run-retry-without-code", F]],
  },
  {
    name: "retry: a retry in the exit-code map without the settings",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { ...RUN, exitCodes: { 0: "success", 75: "retry" } },
      }),
    expect: [["x-ofs/run-retry-code-without-settings", F]],
  },
  {
    name: "retry: an interval under a second",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: {
          ...RUN,
          exitCodes: { 0: "success", 75: "retry" },
          retry: { intervalSeconds: 0, maxRuns: 3 },
        },
      }),
    expect: [["x-ofs/run-retry-interval-too-short", F]],
  },
  {
    name: "retry: unchangedSeconds is a limit on its own",
    base: "full",
    mutate: (f) => retryWith(f, { unchangedSeconds: 60 }),
    expect: [],
  },
  ...[0, -60, 1.5, "60"].map(
    (unchangedSeconds): Case => ({
      name: `retry: an unchangedSeconds of ${JSON.stringify(unchangedSeconds)}, beside a limit that is valid`,
      base: "full",
      mutate: (f) => retryWith(f, { unchangedSeconds, timeoutSeconds: 600 }),
      expect: [["x-ofs/run-retry-unchanged-not-positive", F]],
    }),
  ),
  {
    name: "retry: neither a run limit nor a timeout",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: {
          ...RUN,
          exitCodes: { 0: "success", 75: "retry" },
          retry: { intervalSeconds: 30 },
        },
      }),
    expect: [["x-ofs/run-retry-no-limit", F]],
  },
  {
    name: "retry: a result the schema does not know",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], {
        run: { ...RUN, exitCodes: { 0: "success", 75: "later" } },
      }),
    expect: [["schema/enum", F]],
  },

  // ----- x-ofs.when on an edge: the runtime follows the list ------------------------
  {
    name: "when: conditions on every edge of a list are valid",
    base: "full",
    mutate: (f) => conditions(f, { output: "risk", equals: "low" }),
    expect: [],
  },
  {
    name: "when: an unknown key",
    base: "full",
    mutate: (f) =>
      conditions(f, { output: "risk", equals: "low", unless: "big" }),
    expect: [["x-ofs/when-unknown-key", F]],
  },
  {
    // What the diagnostic says, and its other causes: `when-work-unchanged.test.ts`.
    name: "when: workUnchanged that is not true",
    base: "full",
    mutate: (f) =>
      conditions(f, { output: "risk", equals: "low", workUnchanged: "yes" }),
    expect: [["x-ofs/when-work-unchanged", F]],
  },
  {
    name: "when: neither equals nor in",
    base: "full",
    mutate: (f) => conditions(f, { output: "risk" }),
    expect: [["x-ofs/when-one-of-equals-in", F]],
  },
  {
    name: "when: both equals and in",
    base: "full",
    mutate: (f) =>
      conditions(f, { output: "risk", equals: "low", in: ["low"] }),
    expect: [["x-ofs/when-one-of-equals-in", F]],
  },
  {
    name: "when: a value that is not a scalar",
    base: "full",
    mutate: (f) => conditions(f, { output: "risk", equals: { tier: "low" } }),
    expect: [["x-ofs/when-invalid-value", F]],
  },
  {
    name: "when: an empty in list",
    base: "full",
    mutate: (f) => conditions(f, { output: "risk", in: [] }),
    expect: [["x-ofs/when-invalid-value", F]],
  },
  {
    name: "when: of names a stage that is not in the scope",
    base: "full",
    mutate: (f) =>
      conditions(f, { output: "risk", of: "nosuch", equals: "low" }),
    expect: [["x-ofs/when-unknown-stage", F]],
  },
  {
    // A `start` edge leaves no stage, so its condition has to name the stage it reads.
    name: "when: a start edge without of",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "start", "to", 0, "x-ofs"], {
        when: { output: "risk", equals: "low" },
      }),
    expect: [["x-ofs/when-unknown-stage", F]],
  },
  {
    name: "when: without the when sentence beside it",
    base: "full",
    mutate: (f) => {
      conditions(f, { output: "risk", equals: "low" });
      f.del(F, [...STAGES, "triage", "to", 0, "when"]);
    },
    expect: [
      ["schema/required", F],
      ["x-ofs/when-without-sentence", F],
    ],
  },
  {
    // The last edge of the list may carry no condition; an earlier one may not (322).
    name: "when: a mixed edge list",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "triage", "to", 1, "x-ofs"], {
        when: { output: "risk", equals: "low" },
      }),
    expect: [["x-ofs/when-mixed-list", F]],
  },
  {
    name: "when: a last edge without a condition is the fallback, not a mixed list",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "triage", "to", 0, "x-ofs"], {
        when: { output: "risk", equals: "low" },
      }),
    expect: [],
  },
  {
    name: "when: an unknown key under an edge's x-ofs",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "triage", "to", 0, "x-ofs"], { unless: "big" }),
    expect: [["schema/unknown-property", F]],
  },

  // ----- the same conditions in a shared blueprint ----------------------------------
  {
    name: "when: conditions in a shared blueprint are valid",
    base: "minimal",
    mutate: (f) =>
      component(
        f,
        `        - stage: end
          when: The work is not done.
          x-ofs:
            when: { output: status, in: [failed, unclear] }`,
      ),
    expect: [],
  },
  {
    name: "when: a mixed edge list in a shared blueprint",
    base: "minimal",
    mutate: (f) =>
      component(
        f,
        `        - stage: end
          when: Anything else.`,
      ),
    expect: [["extends/invalid-component", F]],
  },
  {
    name: "when: a bad condition in a shared blueprint",
    base: "minimal",
    mutate: (f) =>
      component(
        f,
        `        - stage: end
          when: The work is not done.
          x-ofs:
            when: { output: status, equals: failed, unless: never }`,
      ),
    expect: [["extends/invalid-component", F]],
  },
];
