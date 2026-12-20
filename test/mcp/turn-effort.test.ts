/**
 * The reasoning effort of a turn in the MCP record of a task's log: `get_task_log` renders the
 * same lines `ofs log` does, so an agent reading them sees the level each turn ran at and who
 * decided it.
 */
import { describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { fakeDrivers, sampleRules, useTemp } from "../runtime/helpers.js";
import { connect, StartResult, TaskLog, twoFactories } from "./helpers.js";

const temp = useTemp();

describe("ofs MCP server: the log of a task names the effort of each turn", () => {
  it("carries the level the agent reported and who decided it", async () => {
    const f = await twoFactories(temp);
    // The implementer's agent reports the level the runtime selected for it.
    const drivers = fakeDrivers(
      sampleRules([
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done(
            { summary: "wrote change.txt" },
            {
              files: { "change.txt": "ready\n" },
              reasoning: { level: "medium", source: "selected" },
            },
          ),
        },
      ]),
    );
    const mcp = await connect({
      home: f.home,
      driverFactory: drivers.factory,
      spawnPid: process.pid,
    });
    try {
      const started = StartResult.parse(
        (
          await mcp.call("start_task", {
            request: "make the change",
            cwd: f.webRepo,
          })
        ).json,
      );
      const runner = openRuntime({
        env: f.env,
        driverFactory: drivers.factory,
        pollMs: 20,
      });
      try {
        await runStartLoop(runner, { drain: true });
      } finally {
        await runner.close();
      }

      const log = TaskLog.parse(
        (
          await mcp.call("get_task_log", {
            task: started.task.taskId,
            tail: 200,
          })
        ).json,
      );
      expect(log.log).toContain(
        "turn stage implement by implementer, attempt 1 (claude-code/test-model, effort medium (selected))",
      );
    } finally {
      await mcp.close();
    }
  });
});
