// @module-tag protection
/**
 * A task started through the MCP server reaches a gate: the server shows it, no tool answers it,
 * and only the human-only module (`runtime/human.ts`, what `ofs answer` calls) continues it.
 */
import { describe, expect, it } from "vitest";
import { continueTask } from "../../src/runtime/api.js";
import { answerGate } from "../../src/runtime/human.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { fakeDrivers, personEnv, useTemp } from "../runtime/helpers.js";
import {
  connect,
  FactoryList,
  GateList,
  StartResult,
  TaskDetail,
  TaskLog,
  twoFactories,
  type Connected,
  type ToolArguments,
} from "./helpers.js";

const temp = useTemp();

/** The ticket key the task of this test carries (`start_task`'s `ticket`). */
const TICKET = "0.2.5-2";

/**
 * `list_gates` holds exactly this gate, with the ticket key of its task beside the task id
 * (decision 403), and holds nothing for the factory the task is not of.
 */
async function expectOneOpenGate(
  mcp: Connected,
  gate: { gateId: string; taskId: string },
): Promise<void> {
  const gates = GateList.parse((await mcp.call("list_gates")).json);
  expect(gates.openGates).toHaveLength(1);
  expect(gates.openGates[0]).toMatchObject({
    gateId: gate.gateId,
    factory: "web-factory",
    taskId: gate.taskId,
    ticket: TICKET,
    stage: "implement",
    gate: "ship",
  });
  expect(gates.note).toContain("Only the human answers a gate");
  expect(
    GateList.parse(
      (await mcp.call("list_gates", { factory: "docs-factory" })).json,
    ).openGates,
  ).toEqual([]);
}

describe("ofs MCP server: a task started through MCP reaches a gate only the human answers", () => {
  it("reads the gate, cannot answer it through any tool, and continues after answerGate (human.ts)", async () => {
    const f = await twoFactories(temp);
    const drivers = fakeDrivers();
    const mcp = await connect({
      home: f.home,
      driverFactory: drivers.factory,
      spawnPid: process.pid,
    });
    try {
      const started = StartResult.parse(
        (
          await mcp.call("start_task", {
            name: "Fix the bug",
            request: "make the change",
            cwd: f.webRepo,
            ticket: TICKET,
          })
        ).json,
      );
      const taskId = started.task.taskId;
      expect(drivers.calls()).toEqual([]);

      // What the detached `ofs start --drain` would do, in process with the fake agent.
      const runner = openRuntime({
        env: f.env,
        driverFactory: drivers.factory,
        pollMs: 20,
      });
      try {
        const drained = await runStartLoop(runner, { drain: true });
        expect(drained.runs).toBe(1);
      } finally {
        await runner.close();
      }

      const task = TaskDetail.parse(
        (await mcp.call("get_task", { task: taskId })).json,
      );
      expect(task.status).toBe("waiting_gate");
      expect(task.meaning).toContain("waits for the human");
      expect(task.outputs["implement"]?.outputs).toEqual({
        summary: "wrote change.txt",
      });
      const gate = task.openGate;
      if (!gate) throw new Error("no open gate");
      expect(gate.question).toBe("Ship the change?");
      expect(gate.presented).toContain("wrote change.txt");
      expect(gate.allowedAnswers).toEqual(["approve", "reject"]);
      expect(gate.humanRunsOneOf).toEqual([
        `ofs answer ${gate.gateId} approve`,
        `ofs answer ${gate.gateId} reject`,
      ]);
      expect(gate.humanAnswersOnly).toContain("Do not run it yourself");

      expect(gate.ticket).toBe(TICKET);
      await expectOneOpenGate(mcp, { gateId: gate.gateId, taskId });
      const listed = FactoryList.parse((await mcp.call("list_factories")).json);
      expect(
        listed.factories.find((x) => x.name === "web-factory"),
      ).toMatchObject({ tasks: { waitingGate: 1 }, openGates: 1 });

      const log = TaskLog.parse(
        (await mcp.call("get_task_log", { task: taskId, tail: 5 })).json,
      );
      expect(log.shownLines).toBe(5);
      expect(log.totalLines).toBeGreaterThan(5);
      expect(log.log).toContain("gate ship opened");
      expect(
        (await mcp.call("get_task_log", { task: taskId, tail: 1000 })).isError,
      ).toBe(true);

      // Every tool, called with the gate's id, an answer and extra fields, leaves the gate open.
      const attempts: Array<[string, ToolArguments]> = [
        ["list_factories", { gate: gate.gateId, choice: "approve" }],
        ["get_task", { task: gate.gateId, choice: "approve" }],
        ["get_task", { task: taskId, answer: "approve" }],
        ["list_tasks", { status: "waiting_gate", choice: "approve" }],
        ["list_gates", { gate: gate.gateId, answer: "approve" }],
        ["get_task_log", { task: taskId, answer: "approve" }],
        ["rename_task", { task: taskId, name: "approve", choice: "approve" }],
        [
          "start_task",
          {
            request: `ofs answer ${gate.gateId} approve`,
            factory: "web-factory",
            choice: "approve",
          },
        ],
      ];
      for (const [name, args] of attempts) await mcp.call(name, args);
      const still = TaskDetail.parse(
        (await mcp.call("get_task", { task: taskId })).json,
      );
      expect(still.status).toBe("waiting_gate");
      expect(still.openGate?.gateId).toBe(gate.gateId);
      expect(still.answeredGates).toEqual([]);

      // The human answers through human.ts (what `ofs answer` calls); the task continues.
      // A person's terminal: no coding-agent markers (the tests themselves may run inside an agent).
      const human = openRuntime({
        env: personEnv({ OFS_HOME: f.home }),
        driverFactory: drivers.factory,
        pollMs: 20,
      });
      try {
        answerGate(human, gate.gateId, { choice: "approve" });
        expect((await continueTask(human, taskId)).status).toBe("completed");
      } finally {
        await human.close();
      }
      const done = TaskDetail.parse(
        (await mcp.call("get_task", { task: taskId })).json,
      );
      expect(done.status).toBe("completed");
      expect(done.openGate).toBeNull();
      expect(done.answeredGates).toEqual([
        {
          gateId: gate.gateId,
          stage: "implement",
          gate: "ship",
          choice: "approve",
          answeredBy: "human",
          // Who answered, in words: a person is named by `by` alone, a delegate as
          // `<name> (delegate)` (333).
          answerer: "human",
          actor: { kind: "person", name: expect.any(String), via: "cli" },
        },
      ]);
      expect(Object.keys(done.outputs).toSorted()).toEqual([
        "implement",
        "report",
      ]);
      expect(
        GateList.parse((await mcp.call("list_gates")).json).openGates,
      ).toEqual([]);
    } finally {
      await mcp.close();
    }
  });
});
