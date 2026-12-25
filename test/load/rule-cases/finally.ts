/**
 * Rule cases: the steps the runtime runs when a task reaches an end (`x-ofs.finally` on the
 * blueprint). See docs/execution.md and docs/validation.md.
 */
import { F, CHECK, QUALITY, REVIEWER, STAGES, type Case } from "./support.js";

/** One task of the `full` fixture's `core` benchmark suite. */
const BENCH_TASK = "benchmarks/core/tasks/first.yaml";

/** One step, as a valid one is written. */
const STEP = { name: "cleanup", shell: "sh", command: "rm -rf build" };
const FINALLY = [STEP];

export const FINALLY_CASES: Case[] = [
  {
    name: "finally: steps on the blueprint are valid",
    base: "full",
    mutate: (f) => f.set(F, ["blueprint", "x-ofs"], { finally: FINALLY }),
    expect: [],
  },
  {
    name: "finally: every field of a step is valid",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [
          {
            ...STEP,
            cwd: "reports",
            timeoutSeconds: 30,
            env: { TASK: "{{task.id}}", DONE: "{{outputs.triage.result}}" },
          },
          { name: "notify", shell: "bash", command: "notify --done" },
        ],
      }),
    expect: [],
  },
  {
    name: "steps: a cwd that is the folder of the one repository is not needed",
    base: "full",
    mutate: (f) =>
      f
        .set(F, ["repositories", 2, "deferred"], true)
        .set(F, ["blueprint", "x-ofs"], {
          finally: [{ ...STEP, cwd: "web" }],
          setup: [
            { ...STEP, cwd: "./web/" },
            { ...STEP, name: "inside", cwd: "web/docs" },
            { ...STEP, name: "other", cwd: "docs" },
          ],
        }),
    expect: [
      ["x-ofs/step-cwd-not-needed", F],
      ["x-ofs/step-cwd-not-needed", F],
    ],
    warningsOnly: true,
  },
  {
    name: "steps: a cwd that is the folder of one of two repositories is needed",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], { setup: [{ ...STEP, cwd: "web" }] }),
    expect: [],
  },
  {
    name: "finally: an unknown key in a step",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, retry: { intervalSeconds: 30 } }],
      }),
    expect: [["x-ofs/finally-unknown-key", F]],
  },
  {
    name: "finally: a step without a command",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ name: "cleanup", shell: "sh" }],
      }),
    expect: [["x-ofs/finally-missing-field", F]],
  },
  {
    name: "finally: a step without a name",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ shell: "sh", command: "rm -rf build" }],
      }),
    expect: [["x-ofs/finally-missing-field", F]],
  },
  {
    name: "finally: a step without a shell",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ name: "cleanup", command: "rm -rf build" }],
      }),
    expect: [["x-ofs/finally-missing-field", F]],
  },
  {
    name: "finally: two steps with the same name",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], { finally: [STEP, { ...STEP }] }),
    expect: [["x-ofs/finally-duplicate-name", F]],
  },
  {
    name: "finally: a placeholder in a step's command",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, command: "notify {{task.id}}" }],
      }),
    expect: [["x-ofs/finally-placeholder-in-command", F]],
  },
  {
    name: "finally: a placeholder in a step's folder",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, cwd: "{{task.id}}" }],
      }),
    expect: [["x-ofs/finally-placeholder-in-command", F]],
  },
  {
    name: "finally: a step's env value that is neither a literal nor one reference",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, env: { TICKET: "id {{task.id}}" } }],
      }),
    expect: [["x-ofs/run-invalid-env-reference", F]],
  },
  {
    name: "finally: a step's env entry that names a variable the runtime sets",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, env: { OFS_TASK_STATUS: "completed" } }],
      }),
    expect: [["x-ofs/run-reserved-env-name", F]],
  },
  {
    name: "finally: a step name with a slash in it",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, name: "clean/up" }],
      }),
    expect: [["schema/pattern", F]],
  },
  {
    // A stage name may not be start, end or foreman either (`blueprint/invalid-stage-name`);
    // a finally step's name uses the same characters, so the same words are refused.
    name: "finally: a step named start",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, name: "start" }],
      }),
    expect: [["schema/not", F]],
  },
  {
    name: "finally: a step named end",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, name: "end" }],
      }),
    expect: [["schema/not", F]],
  },
  {
    name: "finally: a step named foreman",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, name: "foreman" }],
      }),
    expect: [["schema/not", F]],
  },
  {
    // The blueprint has no stage of this name: unlike a stage that exists but never ran (the
    // empty string at runtime, docs/execution.md), this can never resolve and is refused.
    name: "finally: a step's env reference to a stage the blueprint does not have",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        finally: [{ ...STEP, env: { RISK: "{{outputs.no_such_stage.key}}" } }],
      }),
    expect: [["x-ofs/run-unknown-env-stage", F]],
  },

  // ----- the places the steps may not be declared ----------------------------------
  {
    // The schema refuses the unknown key too; the code says where the steps belong.
    name: "finally: on a stage",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "wrapup", "x-ofs"], { finally: FINALLY }),
    expect: [
      ["schema/unknown-property", F],
      ["x-ofs/finally-not-on-blueprint", F],
    ],
  },
  {
    name: "finally: on the factory",
    base: "full",
    mutate: (f) => f.set(F, ["x-ofs", "finally"], FINALLY),
    expect: [
      ["schema/unknown-property", F],
      ["x-ofs/finally-not-on-blueprint", F],
    ],
  },
  {
    name: "finally: on a gate",
    base: "full",
    mutate: (f) =>
      f.set(F, [...CHECK, "gates", "signoff", "x-ofs"], {
        answers: ["yes", "no"],
        finally: FINALLY,
      }),
    expect: [
      ["schema/unknown-property", F],
      ["x-ofs/finally-not-on-blueprint", F],
    ],
  },
  {
    name: "finally: on an edge",
    base: "full",
    mutate: (f) =>
      f.set(F, [...STAGES, "triage", "to", 0, "x-ofs"], { finally: FINALLY }),
    expect: [
      ["schema/unknown-property", F],
      ["x-ofs/finally-not-on-blueprint", F],
    ],
  },
  {
    name: "finally: on an MCP server entry",
    base: "full",
    mutate: (f) =>
      f.set(F, ["mcpServers", "docs", "x-ofs"], { finally: FINALLY }),
    expect: [
      ["schema/unknown-property", F],
      ["x-ofs/finally-not-on-blueprint", F],
    ],
  },
  {
    name: "finally: on a worker",
    base: "full",
    mutate: (f) => f.set(REVIEWER, ["x-ofs"], { finally: FINALLY }),
    expect: [
      ["schema/unknown-property", REVIEWER],
      ["x-ofs/finally-not-on-blueprint", REVIEWER],
    ],
  },
  {
    // workerDefaults allows any `x-` key through with no sub-schema (every worker's own model or
    // harness is required there instead), so this diagnostic alone says the steps are misplaced.
    name: "finally: on worker defaults",
    base: "full",
    mutate: (f) => f.set(F, ["workerDefaults", "x-ofs"], { finally: FINALLY }),
    expect: [["x-ofs/finally-not-on-blueprint", F]],
  },
  {
    // No check by place names scorer defaults: the walk of the whole document refuses it.
    name: "finally: on scorer defaults",
    base: "full",
    mutate: (f) => f.set(F, ["scorerDefaults", "x-ofs"], { finally: FINALLY }),
    expect: [["x-ofs/finally-not-on-blueprint", F]],
  },
  {
    name: "finally: on a scorer",
    base: "full",
    mutate: (f) => f.set(QUALITY, ["x-ofs"], { finally: FINALLY }),
    expect: [
      ["schema/unknown-property", QUALITY],
      ["x-ofs/finally-not-on-blueprint", QUALITY],
    ],
  },
  {
    name: "finally: on a benchmark task",
    base: "full",
    mutate: (f) => f.set(BENCH_TASK, ["x-ofs"], { finally: FINALLY }),
    expect: [
      ["schema/unknown-property", BENCH_TASK],
      ["x-ofs/finally-not-on-blueprint", BENCH_TASK],
    ],
  },

  // ----- `x-ofs.setup`: declared and checked as the steps of `x-ofs.finally` ------------
  {
    name: "setup: steps on the blueprint are valid",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        setup: [
          {
            name: "install",
            shell: "sh",
            command: "npm ci",
            timeoutSeconds: 600,
          },
          { ...STEP, env: { TASK: "{{task.id}}" } },
        ],
        finally: FINALLY,
      }),
    expect: [],
  },
  {
    name: "setup: an unknown key in a step",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        setup: [{ ...STEP, retry: { intervalSeconds: 30 } }],
      }),
    expect: [["x-ofs/setup-unknown-key", F]],
  },
  {
    name: "setup: a step without a command",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        setup: [{ name: "install", shell: "sh" }],
      }),
    expect: [["x-ofs/setup-missing-field", F]],
  },
  {
    name: "setup: two steps with the same name",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], { setup: [STEP, { ...STEP }] }),
    expect: [["x-ofs/setup-duplicate-name", F]],
  },
  {
    name: "setup: a placeholder in a step's command",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        setup: [{ ...STEP, command: "install {{task.id}}" }],
      }),
    expect: [["x-ofs/setup-placeholder-in-command", F]],
  },
  {
    name: "setup: a step's env entry that names a variable the runtime sets",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        setup: [{ ...STEP, env: { OFS_TASK_ID: "x" } }],
      }),
    expect: [["x-ofs/run-reserved-env-name", F]],
  },
  {
    name: "setup: a step's env reference to a stage the blueprint does not have",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], {
        setup: [{ ...STEP, env: { RISK: "{{outputs.no_such_stage.key}}" } }],
      }),
    expect: [["x-ofs/run-unknown-env-stage", F]],
  },
  {
    name: "setup: a step named end",
    base: "full",
    mutate: (f) =>
      f.set(F, ["blueprint", "x-ofs"], { setup: [{ ...STEP, name: "end" }] }),
    expect: [["schema/not", F]],
  },
  {
    name: "setup: on a stage",
    base: "full",
    mutate: (f) => f.set(F, [...STAGES, "wrapup", "x-ofs"], { setup: FINALLY }),
    expect: [
      ["schema/unknown-property", F],
      ["x-ofs/setup-not-on-blueprint", F],
    ],
  },
  {
    name: "setup: on worker defaults",
    base: "full",
    mutate: (f) => f.set(F, ["workerDefaults", "x-ofs"], { setup: FINALLY }),
    expect: [["x-ofs/setup-not-on-blueprint", F]],
  },
];
