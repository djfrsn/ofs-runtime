/**
 * The machine's roles are read when a turn starts and when a reviewer is assigned
 * (docs/config.md): an edit of the machine config made while a task runs applies to its next turn,
 * and a config that cannot be used at that moment changes nothing. The scripted agent makes the
 * edit inside a turn, so it always falls between the start of that turn and the start of the next.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { updateConfig, type MachineConfig } from "../../src/registry/config.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import { logOf, registered, reviewRules, type LogEvent } from "./helpers.js";
import { ANTHROPIC_ONLY } from "./machines.js";

const temp = useTemp();

type RolesOf = NonNullable<MachineConfig["roles"]>;

/** Changes `roles` in the machine config of `home`, as a person's edit does. */
function edit(home: string, change: (roles: RolesOf) => void): void {
  updateConfig({ OFS_HOME: home }, (config) => {
    config.roles ??= {};
    change(config.roles);
  });
}

/** Does `during` in the given attempt of the implement turn, whose answer is then not accepted. */
function rejectedAttempt(attempt: number, during: () => void): FakeRule {
  return {
    kind: "stage",
    stage: "implement",
    attempt,
    reply: () => {
      during();
      return reply.raw("no result block");
    },
  };
}

/** Puts a stage of the implementer, which changes no file, between implement and review. */
function withExplainStage(factory: string): void {
  const file = join(factory, "factory.yaml");
  writeFileSync(
    file,
    readFileSync(file, "utf8")
      .replace("to: review", "to: explain")
      .replace(
        /^( +)review:$/m,
        "$1explain:\n$1  worker: implementer\n$1  prompt: Say what changed.\n$1  outputs: A summary.\n$1  to: review\n$1review:",
      ),
  );
}

/**
 * Queues a task and runs it to its end in one `ofs start --drain`; `rules` get the home, and
 * `change` may edit the factory's files before the task is made.
 */
async function runTask(
  rules: (home: string) => FakeRule[],
  change: (factory: string) => void = () => undefined,
) {
  const { home, repo, factory } = await registered(temp, ANTHROPIC_ONLY, {
    defaults: { maxAttempts: 3 },
  });
  change(factory);
  const config = readFileSync(join(home, "config.yaml"), "utf8");
  const drivers = fakeDrivers(reviewRules({ extra: rules(home) }));
  const opts = { home, driverFactory: drivers.factory };
  const queued = await cli(["run", "Add a greet function.", "--detach"], {
    ...opts,
    cwd: repo,
  });
  const taskId = taskIdFrom(queued.out);
  const start = await cli(["start", "--drain"], opts);
  expect(start.code, start.out + start.err).toBe(0);
  expect(start.out).toContain(`${taskId} completed`);
  // `ofs log` is a new process: with no valid config read before, it refuses an invalid one.
  writeFileSync(join(home, "config.yaml"), config);
  const modelsOf = (stage: string) =>
    drivers
      .calls()
      .filter((c) => c.kind === "stage" && c.meta.stage === stage)
      .map((c) => c.worker.harness.model);
  return { home, start, log: await logOf(home, taskId), modelsOf };
}

/** The model each event of this type of the stage names. */
const logged = (log: LogEvent[], type: string, stage: string) =>
  log.filter((e) => e.type === type && e.stage === stage).map((e) => e.model);

describe("a role edited while a task runs", () => {
  it("is used by the next turn, and the log names the model of each turn", async () => {
    const run = await runTask((home) => [
      rejectedAttempt(1, () =>
        edit(home, (roles) => {
          roles["worker"] = {
            adapter: "claude-code",
            model: "haiku",
            reasoningLevel: "low",
          };
        }),
      ),
    ]);
    expect(run.modelsOf("implement")).toEqual(["opus", "haiku"]);
    for (const type of ["turn.started", "turn.completed"])
      expect(logged(run.log, type, "implement"), type).toEqual([
        "opus",
        "haiku",
      ]);
    // The rejection of the first turn's answer belongs to the first turn's model.
    expect(logged(run.log, "output.rejected", "implement")).toEqual(["opus"]);
  });

  it("is used when a reviewer is assigned; the author stays the model that wrote the change", async () => {
    const run = await runTask((home) => [
      {
        kind: "stage",
        stage: "implement",
        reply: () => {
          edit(home, (roles) => {
            roles["worker"] = { adapter: "codex", model: "gpt-6.1-sol" };
            roles["reviewer"] = {
              adapter: "claude-code",
              model: "haiku",
              candidates: [{ adapter: "codex", model: "gpt-6.1-sol" }],
            };
          });
          return reply.done(
            { summary: "done" },
            { files: { "src/greet.js": "export const greet = 1;\n" } },
          );
        },
      },
    ]);
    const assigned = run.log.find((e) => e.type === "review.assigned");
    // Written by opus: Codex is the independent one, whatever the worker's role says by now.
    expect(assigned?.payload).toMatchObject({
      adapter: "codex",
      model: "gpt-6.1-sol",
      authorAdapter: "claude-code",
      authorModel: "opus",
      independence: "different-family",
    });
    expect(run.modelsOf("review")).toEqual(["gpt-6.1-sol"]);
  });

  it("does not make a later turn that changed nothing the author", async () => {
    const run = await runTask(
      (home) => [
        {
          kind: "stage",
          stage: "implement",
          reply: () => {
            edit(home, (roles) => {
              roles["worker"] = { adapter: "codex", model: "gpt-6.1-sol" };
            });
            return reply.done(
              { summary: "done" },
              { files: { "src/greet.js": "export const greet = 1;\n" } },
            );
          },
        },
        {
          kind: "stage",
          stage: "explain",
          reply: reply.done({ summary: "a greeting" }),
        },
      ],
      withExplainStage,
    );
    // The same worker ran again on the new model before the review, and committed nothing.
    expect(run.modelsOf("explain")).toEqual(["gpt-6.1-sol"]);
    const assigned = run.log.find((e) => e.type === "review.assigned");
    expect(assigned?.payload).toMatchObject({
      author: "implementer",
      authorAdapter: "claude-code",
      authorModel: "opus",
    });
  });
});

describe("a machine config that cannot be used when a turn starts", () => {
  it("invalid: the turn uses the last valid one, and one line names the file and the error", async () => {
    let file = "";
    const run = await runTask((home) => [
      rejectedAttempt(1, () =>
        edit(home, (roles) => {
          roles["worker"] = { adapter: "claude-code", model: "haiku" };
        }),
      ),
      rejectedAttempt(2, () => {
        file = join(home, "config.yaml");
        writeFileSync(file, "roles:\n  worker: { adapter: claude-code }\n");
      }),
    ]);
    expect(run.modelsOf("implement")).toEqual(["opus", "haiku", "haiku"]);
    const said = run.start.out.split("\n").filter((l) => l.includes(file));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("cannot be used, the last valid config stays");
    expect(said[0]).toContain("roles.worker.model");
    expect(run.log.map((e) => e.type)).not.toContain("error");
  });

  it("a role on an adapter this machine does not have: the turn keeps the last mapping", async () => {
    const run = await runTask((home) => [
      rejectedAttempt(1, () =>
        edit(home, (roles) => {
          roles["worker"] = { adapter: "nowhere", model: "m" };
        }),
      ),
    ]);
    expect(run.modelsOf("implement")).toEqual(["opus", "opus"]);
    const said = run.start.out
      .split("\n")
      .filter((l) => l.includes("config.yaml"));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain("`roles.worker.adapter` is `nowhere`");
  });
});
