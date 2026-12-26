// @module-tag ordinary
/**
 * How far a task is in the states its factory names (docs/execution.md, "States of a task"), run by
 * the scripted agent and read from every place that says it. Marks are in `mark.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { agentTask, agentTaskRecord } from "../../src/mcp/records.js";
import { listTasks, ReadHome } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type { TasksResponse } from "../../src/ui/server/api-types.js";
import { json, PAGE_ROOT, startUiServer } from "../ui/helpers.js";
import { closeBeforeRemoval, useTemp } from "./helpers.js";
import { LAND, statesHome } from "./states-kit.js";

const temp = useTemp();

const byId = (all: { id: string; states?: unknown }[]) =>
  Object.fromEntries(all.map(({ id, states }) => [id, states]));

describe("the states of a task", () => {
  it("are reached with the last of their stages, and say how much of the next is green", async () => {
    const s = await statesHome(temp);
    const task = await s.start("code");
    expect(await s.shown(task.id)).toEqual([
      "  states: none reached",
      "    Tested: 1 of 2 green; check is waiting",
      "    Merged: 0 of 1 green",
      "    Done: 0 of 2 green",
    ]);
    const landing = await s.answer(task.gate, "approve");
    expect(await s.shown(task.id)).toEqual([
      "  states: Tested reached",
      "    Tested: reached, 2 of 2 green",
      "    Merged: 0 of 1 green; land is waiting",
      "    Done: 0 of 2 green",
    ]);
    expect((await s.run(["tasks"])).out).toContain(
      "  state: Tested; Merged 0 of 1 green\n",
    );
    await s.answer(landing, "approve");
    // After its end too: the marks are still to come.
    expect((await s.run(["tasks"])).out).toContain(
      "  state: Merged; Done 0 of 2 green\n",
    );
  });

  it("are open again while the work of a stage is done again", async () => {
    const s = await statesHome(temp);
    const task = await s.start("code");
    const landing = await s.answer(task.gate, "approve");
    expect((await s.states(task.id))?.reached).toBe("Tested");
    const again = await s.answer(landing, "rework");
    const reopened = await s.states(task.id);
    expect(reopened?.reached).toBeUndefined();
    expect(reopened?.states[0]).toMatchObject({
      reached: false,
      green: 1,
      of: 2,
      parts: [
        { name: "build", is: "green" },
        { name: "check", is: "waiting" },
      ],
    });
    expect(reopened?.states[1]?.parts).toEqual([
      { name: "land", kind: "stage", is: "open" },
    ]);
    await s.answer(again, "approve");
    expect((await s.states(task.id))?.reached).toBe("Tested");
  });

  it("do not need a stage the route leaves out, and do not count it as green", async () => {
    const s = await statesHome(temp);
    const task = await s.start("docs");
    expect(await s.shown(task.id)).toEqual([
      "  states: Tested reached",
      "    Tested: reached, 1 of 1 green; check is not needed",
      "    Merged: 0 of 1 green; land is waiting",
      "    Done: 0 of 2 green",
    ]);
  });

  it("are the same for the command, the page's server and an agent's tools", async () => {
    const s = await statesHome(temp);
    await s.start("code");
    const docs = await s.start("docs");
    const home = new ReadHome({ env: s.env });
    const server = await startUiServer({ home, port: 0, webRoot: PAGE_ROOT });
    // The server does not close the home it was given, and Windows keeps the files of an open one.
    closeBeforeRemoval(async () => {
      await server.close();
      home.close();
    });
    const runtime = openRuntime({ env: s.env });
    closeBeforeRemoval(() => runtime.close());

    const { tasks } = await json<TasksResponse>(server.port, "/api/tasks");
    const listed = listTasks(runtime);
    expect(byId(tasks)).toEqual(byId(listed));
    expect(listed.map((task) => agentTask(task).state)).toEqual([
      "none reached; Tested 1 of 2 green",
      "Tested; Merged 0 of 1 green",
    ]);
    expect((await agentTaskRecord(runtime, docs.id)).states).toEqual(
      byId(listed)[docs.id],
    );
  });

  it("stay those the task was created with, and a task from before them says it has none", async () => {
    const s = await statesHome(temp, []);
    const old = await s.start("docs");
    // Nothing anywhere says a word of states while no factory file names any.
    expect(await s.shown(old.id)).toEqual([]);
    expect(await s.states(old.id)).toBeUndefined();
    expect((await s.run(["tasks"])).out).not.toContain("state:");

    s.rewrite();
    const task = await s.start("docs");
    s.rewrite([{ name: "Other", stages: [LAND] }]);
    expect((await s.states(task.id))?.reached).toBe("Tested");
    expect(await s.shown(old.id)).toEqual([
      "  states: none recorded, the factory named none when this task was created; no marks",
    ]);
    // Moved to the present files, it has their states, read from its whole log.
    const accepted = await s.run(["accept", task.id]);
    expect(accepted.code, accepted.err).toBe(0);
    expect(await s.shown(task.id)).toEqual([
      "  states: none reached",
      "    Other: 0 of 1 green; land is waiting",
    ]);
  });
});
