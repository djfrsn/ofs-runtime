/**
 * What a task says about the reasoning level it asked for (`ofs run --effort`): its log, the
 * `ofs show` text and JSON, the task list, the MCP record and the control room's API, and that
 * the rebuild still agrees (`ofs verify`). One task of the review factory, with the fake agent.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { agentTask } from "../../src/mcp/records.js";
import { listTasks } from "../../src/runtime/read.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import { startUiServer } from "../../src/ui/server/server.js";
import { logOf, registered, reviewRules } from "../review/helpers.js";
import { ANTHROPIC_ONLY } from "../review/machines.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import { cli, fakeDrivers, parseJson, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();

/** One finished task of the review factory, started with `--effort high --effort reviewer=low`. */
async function taskWithEffort(): Promise<{ home: string; taskId: string }> {
  const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
  const drivers = fakeDrivers(reviewRules());
  const run = await cli(
    [
      "run",
      "Add a greet function.",
      "--effort",
      "high",
      "--effort",
      "reviewer=low",
    ],
    { home, cwd: repo, driverFactory: drivers.factory },
  );
  expect(run.code, run.err).toBe(0);
  return { home, taskId: taskIdFrom(run.out) };
}

const ASKED = { worker: "high", reviewer: "low" };

describe("what the task asked for", () => {
  it("is in its log, in `ofs show` and in the JSON forms, and the rebuild agrees", async () => {
    const { home, taskId } = await taskWithEffort();
    expect(
      (await logOf(home, taskId)).find((e) => e.type === "task.created")
        ?.payload["effort"],
    ).toEqual(ASKED);
    const log = await cli(["log", taskId], { home });
    expect(log.out).toContain("(effort worker=high, reviewer=low)");

    const text = await cli(["show", taskId], { home });
    expect(text.out).toContain("effort: worker=high, reviewer=low");
    const shown = await cli(["show", taskId, "--json"], { home });
    expect(
      parseJson(
        z.looseObject({ effort: z.record(z.string(), z.string()) }),
        shown.out,
      ).effort,
    ).toEqual(ASKED);
    const tasks = await cli(["tasks", "--json"], { home });
    expect(
      parseJson(
        z.array(z.looseObject({ effort: z.record(z.string(), z.string()) })),
        tasks.out,
      )[0]?.effort,
    ).toEqual(ASKED);

    // No cached row holds the level: it is read from the log, so a rebuild still agrees.
    const verified = await cli(["verify", taskId], { home });
    expect(verified.code, verified.out + verified.err).toBe(0);
  });

  it("is on the MCP task record and on the control room's task endpoint", async () => {
    const { home, taskId } = await taskWithEffort();
    const reader = new ReadHome({ env: { ...process.env, OFS_HOME: home } });
    try {
      // The record the MCP tools return (`get_task`, `list_tasks`) is built from this summary.
      const summary = listTasks(reader).find((t) => t.id === taskId);
      expect(summary, "the task is listed").toBeDefined();
      if (summary !== undefined)
        expect(agentTask(summary).effort).toEqual(ASKED);

      const server = await startUiServer({
        home: reader,
        port: 0,
        webRoot: PAGE_ROOT,
      });
      try {
        const view = await json<TaskResponse>(
          server.port,
          `/api/task/${taskId}`,
        );
        expect(view.task.effort).toEqual(ASKED);
      } finally {
        await server.close();
      }
    } finally {
      reader.close();
    }
  });
});
