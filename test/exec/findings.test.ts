/**
 * `findings: true` on a check and on a command stage (docs/execution.md): what the command printed
 * is one event for each run, an output that is not findings is recorded as that, and the exit code
 * alone decides what becomes of the task.
 */
import { describe, expect, it } from "vitest";
import type { EventOf, OfsEvent } from "../../src/exec/events.js";
import type { Finding } from "../../src/exec/events/findings.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { taskFindings } from "../../src/exec/findings.js";
import { renderTrace } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject } from "../../src/model/types.js";
import { runCommandStage } from "./command-run.js";
import { drive, makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

const finding = (more: Partial<Finding> = {}): Finding => ({
  id: "speed",
  kind: "budget",
  status: "kept",
  says: "It is fast.",
  before: 41,
  measured: 42,
  limit: 50,
  unit: "ms",
  message: "42 ms is within the limit of at most 50 ms.",
  command: "node speed.mjs",
  seconds: 0.2,
  ...more,
});
const BROKEN = finding({
  status: "broken",
  measured: 53,
  message: "53 ms is over the limit of 50 ms; bring it back to 50 ms or less.",
});
const answer = (...findings: Finding[]): string =>
  JSON.stringify({ version: 1, base: "a".repeat(40), findings, errors: [] });

/** A program that prints `text` and exits with `code`; the agent writes it, the check runs it. */
const prints = (text: string, code = 0): string =>
  `process.exitCode = ${code}; process.stdout.write(${JSON.stringify(text)});\n`;

/**
 * Runs a stage whose check is `node answer.cjs`; the agent writes that file, the first program at
 * its first attempt, the second at its second.
 */
async function runCheck(programs: string[], check: JsonObject) {
  const factory = makeFactory({
    name: "guarantees",
    root: `${ctx.home}/checkouts/guarantees`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: {
          worker: "foreman",
          x: {
            checks: [{ name: "guarantees", run: "node answer.cjs", ...check }],
          },
          to: "end",
        },
      },
    },
  });
  const store = Store.open(factory);
  const agent = new FakeAgent(
    scriptTable(
      programs.map((text, i) => ({
        kind: "stage" as const,
        stage: "implement",
        attempt: i + 1,
        reply: reply.done({}, { files: { "answer.cjs": text } }),
      })),
    ),
    { sessions: store.sessions },
  );
  const executor = new Executor({ factory, store, driver: agent });
  const task = executor.createTask("Make it faster.");
  const { outcome } = await drive(executor, task.id, []);
  const events = store.events(task.id);
  return { outcome, store, events, calls: agent.calls, taskId: task.id };
}

const recorded = (events: readonly OfsEvent[]) =>
  events.filter(
    (e): e is EventOf<"findings.recorded"> => e.type === "findings.recorded",
  );

describe("a check that declares findings", () => {
  it("records each run once and gives the agent the message in the same conversation", async () => {
    const { outcome, store, events, calls, taskId } = await runCheck(
      [prints(answer(BROKEN), 1), prints(answer(finding()))],
      { findings: true },
    );
    expect(outcome.status).toBe("completed");
    const [first, second, ...more] = recorded(events);
    expect(more).toEqual([]);
    expect(first).toMatchObject({
      stage: "implement",
      payload: {
        visit: 1,
        kind: "check",
        name: "check guarantees",
        base: "a".repeat(40),
        findings: [BROKEN],
        errors: [],
      },
    });
    const types = events.map((e) => e.type);
    expect(types.indexOf("findings.recorded")).toBe(
      types.indexOf("check.ran") + 1,
    );

    expect(calls).toHaveLength(2);
    expect(calls[1]?.sessionKey).toBe(calls[0]?.sessionKey);
    expect(calls[1]?.prompt).toContain(BROKEN.message);

    expect(taskFindings(store, taskId)).toEqual({
      findings: {
        runs: 2,
        at: second?.time,
        stage: "implement",
        ...second?.payload,
      },
    });
    expect(renderTrace(events)).toContain(
      "findings of check guarantees: 1 broken",
    );
  });

  it("gives the agent the broken ones when the answer is longer than the output it is sent", async () => {
    const kept = Array.from({ length: 80 }, (_, i) =>
      finding({ id: `kept-${i}` }),
    );
    const { calls, events } = await runCheck(
      [prints(answer(BROKEN, ...kept), 1), prints(answer(finding()))],
      { findings: true },
    );
    expect(recorded(events)[0]?.payload.findings).toHaveLength(81);
    expect(calls[1]?.prompt).toContain(`broken: speed: ${BROKEN.message}`);
    expect(calls[1]?.prompt).not.toContain("kept-1");
  });

  it.each([
    ["words", "all is well", "not one JSON object"],
    ["nothing", "", "printed nothing"],
    ["another version", '{"version":2,"findings":[],"errors":[]}', "version"],
    [
      "a finding without its number",
      JSON.stringify({ version: 1, findings: [{ id: "a" }], errors: [] }),
      "findings.0.",
    ],
    [
      "more than the bound",
      answer(finding({ says: "x".repeat(128 * 1024) })),
      "longer than",
    ],
  ])(
    "records an output that is %s as not readable, and goes on as the exit code says",
    async (_, text, why) => {
      const { outcome, events, store, taskId } = await runCheck(
        [prints(text)],
        { findings: true },
      );
      expect(outcome.status).toBe("completed");
      const runs = recorded(events);
      expect(runs).toHaveLength(1);
      expect(runs[0]?.payload.findings).toEqual([]);
      expect(runs[0]?.payload.unreadable).toContain(why);
      expect(taskFindings(store, taskId).findings?.unreadable).toContain(why);
    },
  );

  it("records nothing for a check that does not declare it", async () => {
    const { outcome, events, store, taskId } = await runCheck(
      [prints(answer(finding()))],
      {},
    );
    expect(outcome.status).toBe("completed");
    expect(recorded(events)).toEqual([]);
    expect(taskFindings(store, taskId)).toEqual({});
  });

  // The line docs/guarantees.md shows; a check of Windows runs in cmd.exe.
  it.skipIf(process.platform === "win32").each([
    ["goes on when one could not be measured", 2, 1],
    ["goes back when one is broken", 1, 2],
  ])("with `|| test $? -ne 1`, %s", async (_, code, turns) => {
    const { outcome, events, calls } = await runCheck(
      [prints(answer(BROKEN), code), prints(answer(finding()))],
      { run: "node answer.cjs || test $? -ne 1", findings: true },
    );
    expect(outcome.status).toBe("completed");
    expect(calls).toHaveLength(turns);
    expect(recorded(events)).toHaveLength(turns);
  });
});

const command = (text: string, code: number): JsonObject => ({
  shell: "sh",
  command: `printf '%s' '${text}'; exit ${code}`,
  findings: true,
  exitCodes: { 0: "success", 1: "success" },
});

describe("a command stage that declares findings", () => {
  it("records them after its command.ended, whatever the exit code is mapped to", async () => {
    const run = await runCommandStage(ctx.home, command(answer(BROKEN), 1));
    expect(run.status).toBe("completed");
    const [event, ...more] = recorded(run.events);
    expect(more).toEqual([]);
    expect(event).toMatchObject({
      stage: "measure",
      payload: { kind: "command", name: "stage measure", findings: [BROKEN] },
    });
    const types = run.events.map((e) => e.type);
    expect(types.indexOf("findings.recorded")).toBe(
      types.indexOf("command.ended") + 1,
    );
  });

  it("fails by its exit code, not by an output that is no findings", async () => {
    const fine = await runCommandStage(ctx.home, command("words", 0));
    expect(fine.status).toBe("completed");
    expect(recorded(fine.events)[0]?.payload.unreadable).toBeDefined();
  });

  it("keeps the findings of a run whose exit code fails the task", async () => {
    const run = await runCommandStage(ctx.home, command(answer(BROKEN), 2));
    expect(run.status).toBe("failed");
    expect(recorded(run.events)[0]?.payload.findings).toEqual([BROKEN]);
  });
});
