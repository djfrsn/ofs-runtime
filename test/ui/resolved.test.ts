/**
 * The control room's API carries the resolution of a task a person finished by hand
 * (`ofs resolve`, decision 335), for one task and for the task list. No view of its own:
 * the field is there for the page to read, and the status it is beside is unchanged.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { startUiServer } from "../../src/ui/server/server.js";
import type {
  TaskResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  sampleRules,
  taskIdFrom,
  writeFactory,
} from "../runtime/helpers.js";
import { json, PAGE_ROOT } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A home with one failed task a person then resolved, and the task's id. */
async function homeWithResolvedTask(): Promise<{ home: string; id: string }> {
  const root = mkdtempSync(join(tmpdir(), "ofs-ui-resolved-"));
  dirs.push(root);
  const home = join(root, "home");
  const env = personEnv({ OFS_HOME: home });
  await registerFactory(
    writeFactory(join(root, "factory"), {
      name: "resolved-factory",
      repositories: [],
    }),
    { env },
  );
  // `implement` writes no change.txt, so its check fails and the task fails.
  const drivers = fakeDrivers(
    sampleRules([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ summary: "nothing" }),
      },
    ]),
  );
  const run = (args: string[]) =>
    cli(args, { home, driverFactory: drivers.factory });
  const started = await run([
    "run",
    "make a change",
    "--factory",
    "resolved-factory",
  ]);
  expect(started.code, started.err).toBe(1);
  const id = taskIdFrom(started.out);
  const resolved = await run([
    "resolve",
    id,
    "--note",
    "finished and merged by hand",
  ]);
  expect(resolved.code, resolved.err).toBe(0);
  return { home, id };
}

describe("a task a person finished by hand", () => {
  it("is in the API of the task and of the list, with the status unchanged", async () => {
    const { home, id } = await homeWithResolvedTask();
    const reader = new ReadHome({ env: personEnv({ OFS_HOME: home }) });
    const server = await startUiServer({
      home: reader,
      port: 0,
      webRoot: PAGE_ROOT,
    });
    try {
      const list = await json<TasksResponse>(server.port, "/api/tasks");
      const row = list.tasks.find((t) => t.id === id);
      expect(row?.status).toBe("failed");
      expect(row?.resolved).toMatchObject({
        note: "finished and merged by hand",
        by: "human",
      });
      expect(row?.resolved?.commit).toBeUndefined();

      const one = await json<TaskResponse>(server.port, `/api/task/${id}`);
      expect(one.task.status).toBe("failed");
      expect(one.task.resolved?.note).toBe("finished and merged by hand");
      expect(Date.parse(one.task.resolved?.at ?? "")).not.toBeNaN();
    } finally {
      await server.close();
      reader.close();
    }
  });
});
