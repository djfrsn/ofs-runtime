/**
 * Titles by a real model: the prompt of `src/runtime/title-prompt.ts` on eight requests, one short
 * turn each through the `claude-code` adapter, as the runtime asks. It holds that each answer is a
 * title a task can have; whether it reads well is for the eye, so each is printed.
 * Spends less than a cent. Run with `npm run test:real`; never in CI. Needs a signed-in Claude on
 * this machine; the test never signs in.
 */
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { taskSummary } from "../../src/runtime/records.js";
import { writeFactory } from "../runtime/helpers.js";
import { cleanHostEnv } from "./support.js";
import { TITLE_REQUESTS } from "./title-requests.js";

const folder = mkdtempSync(path.join(os.tmpdir(), "ofs-real-title-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe("the title a real model writes", () => {
  it("is one a task can have, for each request", async () => {
    const env = { ...cleanHostEnv(), OFS_HOME: path.join(folder, "home") };
    const dir = writeFactory(path.join(folder, "factory"), {
      name: "title-factory",
      repositories: [],
    });
    const { factory: entry } = await registerFactory(dir, { env });
    const runtime = openRuntime({ env });
    try {
      const { store, executor } = await runtime.prepare(entry);
      const tasks = TITLE_REQUESTS.map(({ about, request }) => ({
        about,
        id: executor.createTask(request).id,
      }));
      for (const { id } of tasks) runtime.writeTitle(entry, id);
      await runtime.titlesWritten();
      for (const { about, id } of tasks) {
        const turns = store.eventsOf(id, ["turn.completed"]);
        const usage = turns.map((e) =>
          e.type === "turn.completed"
            ? `${e.payload.durationMs} ms, $${e.payload.usage?.costUsd}, ${e.model}`
            : "",
        );
        const task = store.getTask(id);
        console.log(
          `${about}: ${task && taskSummary(entry, task, store).name} (${usage.join("; ")})`,
        );
        expect(
          store.eventsOf(id, ["task.renamed", "title.failed"]),
        ).toMatchObject([{ type: "task.renamed" }]);
      }
    } finally {
      await runtime.close();
    }
  });
});
