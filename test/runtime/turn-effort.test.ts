/**
 * The reasoning effort of every turn, as a person reads it: `ofs log` names it beside the
 * adapter and model, `ofs log --json` carries it on the turn's envelope, `ofs show` rolls it up
 * over the task's turns, and `ofs verify` stays clean. An agent that reports no level, and a
 * log written before the runtime recorded one, read "not reported": nothing is guessed.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  makeRepo,
  parseJson,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

/** The envelope fields of a logged turn this test reads. */
const loggedTurn = z.looseObject({
  type: z.string(),
  worker: z.string().optional(),
  adapter: z.string().optional(),
  model: z.string().optional(),
  reasoning: z.object({ level: z.string(), source: z.string() }).optional(),
});

const showSchema = z.looseObject({
  effort: z.array(z.object({ effort: z.string(), turns: z.number() })),
});

/**
 * The sample rules, with the reasoning level each stage's agent reports. The implementer's
 * first attempt misses its output, so its stage has two turns on one conversation: the level
 * can change between them. `undefined` is an agent that reports none.
 */
function rulesReporting(
  first: FakeRule["reply"],
  second: FakeRule["reply"],
  report: FakeRule["reply"],
): FakeRule[] {
  return [
    { kind: "stage", stage: "implement", attempt: 1, reply: first },
    { kind: "stage", stage: "implement", reply: second },
    { kind: "stage", stage: "report", reply: report },
  ];
}

const wroteFile = { files: { "change.txt": "ready\n" } };

/** Runs the sample factory to the end with the given rules; returns the task and the CLI options. */
async function runTask(
  rules: FakeRule[],
): Promise<{ taskId: string; opts: Parameters<typeof cli>[1] }> {
  const home = temp("home");
  const factoryDir = writeFactory(temp("factory"), {
    name: "effort-factory",
    repositories: [{ owner: "acme-test", name: "widget" }],
  });
  const repo = makeRepo(
    join(temp("repo"), "widget"),
    "git@github.com:acme-test/widget.git",
  );
  const opts = { home, driverFactory: fakeDrivers(rules).factory };
  expect((await cli(["register", factoryDir], opts)).code).toBe(0);
  expect((await cli(["checkout", "acme-test/widget", repo], opts)).code).toBe(
    0,
  );
  const run = await cli(["run", "Add a change file"], { ...opts, cwd: repo });
  expect(run.code).toBe(0);
  const taskId = taskIdFrom(run.out);
  const answered = await cli(["answer", gateIdFrom(run.out), "approve"], opts);
  expect(answered.code).toBe(0);
  return { taskId, opts };
}

describe("the reasoning effort of a turn, where a person reads it", () => {
  it("names it in the log, carries it per turn in --json, and rolls it up in ofs show", async () => {
    const { taskId, opts } = await runTask(
      rulesReporting(
        // The first attempt returns no outputs, so the stage asks the same conversation again.
        {
          ...wroteFile,
          result: {},
          reasoning: { level: "low", source: "default" },
        },
        reply.done(
          { summary: "wrote change.txt" },
          { ...wroteFile, reasoning: { level: "high", source: "selected" } },
        ),
        reply.done(
          { report: "shipped" },
          { reasoning: { level: "medium", source: "default" } },
        ),
      ),
    );

    const log = await cli(["log", taskId], opts);
    expect(log.code).toBe(0);
    expect(log.out).toContain(
      "turn stage implement by implementer, attempt 1 (claude-code/test-model, effort low (default))",
    );
    // The level changed between two turns of one conversation, and the log shows the change.
    expect(log.out).toContain(
      "turn stage implement by implementer, attempt 2 (claude-code/test-model, effort high (selected))",
    );
    expect(log.out).toContain(
      "turn stage report by foreman, attempt 1 (claude-code/test-model, effort medium (default))",
    );

    // `--json` carries it per turn, on the envelope beside the adapter and the model.
    const turns = (await cli(["log", taskId, "--json"], opts)).out
      .trim()
      .split("\n")
      .map((line) => parseJson(loggedTurn, line))
      .filter((e) => e.type === "turn.completed");
    expect(turns.map((t) => t.reasoning)).toEqual([
      { level: "low", source: "default" },
      { level: "high", source: "selected" },
      { level: "medium", source: "default" },
    ]);
    expect(turns.every((t) => t.adapter === "claude-code")).toBe(true);

    const show = await cli(["show", taskId], opts);
    expect(show.out).toContain(
      "reasoning effort: high (selected) on 1 turn, low (default) on 1 turn, medium (default) on 1 turn",
    );
    expect(
      parseJson(showSchema, (await cli(["show", taskId, "--json"], opts)).out)
        .effort,
    ).toEqual([
      { effort: "high (selected)", turns: 1 },
      { effort: "low (default)", turns: 1 },
      { effort: "medium (default)", turns: 1 },
    ]);

    expect((await cli(["verify", taskId], opts)).code).toBe(0);
  });

  it("reads 'not reported' for an agent that reports no level, and verifies clean", async () => {
    // No rule carries a reasoning level: every event is as one written before this change.
    const { taskId, opts } = await runTask(
      rulesReporting(
        { ...wroteFile, result: {} },
        reply.done({ summary: "wrote change.txt" }, wroteFile),
        reply.done({ report: "shipped" }),
      ),
    );

    const log = await cli(["log", taskId], opts);
    expect(log.out).toContain(
      "turn stage implement by implementer, attempt 1 (claude-code/test-model, effort not reported)",
    );
    expect(log.out).not.toContain("effort undefined");
    const turns = (await cli(["log", taskId, "--json"], opts)).out
      .trim()
      .split("\n")
      .map((line) => parseJson(loggedTurn, line))
      .filter((e) => e.type === "turn.completed");
    expect(turns.length).toBeGreaterThan(1);
    expect(turns.every((t) => t.reasoning === undefined)).toBe(true);

    const show = await cli(["show", taskId], opts);
    expect(show.out).toContain(
      `reasoning effort: not reported on ${turns.length} turns`,
    );
    const verified = await cli(["verify", taskId], opts);
    expect(verified.code).toBe(0);
    expect(verified.out).toContain("consistent");
  });
});
