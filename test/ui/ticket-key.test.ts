/**
 * The control room's API carries a task's ticket key (`ofs run --ticket`, decision 403):
 * the task list, the task's own page, the inbox and the overview. The pages are checked in
 * `app/src/pages`; here it is the field being there to read.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  InboxResponse,
  OverviewResponse,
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
import { json, PAGE_ROOT, startUiServer } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const KEY = "0.2.5-2";
/** The key of the task that fails: the overview names failed tasks of its own. */
const FAILED_KEY = "0.2.5-3";

/**
 * A home with one task that carries a key and one that does not, both waiting at a gate, and one
 * that carries a key and failed.
 */
async function homeWithKeyedTask(): Promise<{
  home: string;
  keyed: string;
  plain: string;
  failed: string;
}> {
  const root = mkdtempSync(join(tmpdir(), "ofs-ui-ticket-"));
  dirs.push(root);
  const home = join(root, "home");
  await registerFactory(
    writeFactory(join(root, "factory"), {
      name: "ticket-factory",
      repositories: [],
    }),
    { env: personEnv({ OFS_HOME: home }) },
  );
  const drivers = fakeDrivers(sampleRules());
  const run = (args: string[]) =>
    cli(args, { home, driverFactory: drivers.factory });
  const started = await run([
    "run",
    "the slice",
    "--factory",
    "ticket-factory",
    "--ticket",
    KEY,
  ]);
  expect(started.code, started.err).toBe(0);
  const other = await run([
    "run",
    "no slice of its own",
    "--factory",
    "ticket-factory",
  ]);
  expect(other.code, other.err).toBe(0);
  // `implement` writes no change.txt, so its check fails and the task fails.
  const failing = fakeDrivers(
    sampleRules([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ summary: "nothing" }),
      },
    ]),
  );
  const failed = await cli(
    [
      "run",
      "the slice that failed",
      "--factory",
      "ticket-factory",
      "--ticket",
      FAILED_KEY,
    ],
    { home, driverFactory: failing.factory },
  );
  expect(failed.code, failed.err).toBe(1);
  return {
    home,
    keyed: taskIdFrom(started.out),
    plain: taskIdFrom(other.out),
    failed: taskIdFrom(failed.out),
  };
}

describe("a task's ticket key in the control room's API", () => {
  it("is in the task list, the task page, the inbox and the overview", async () => {
    const { home, keyed, plain, failed } = await homeWithKeyedTask();
    const reader = new ReadHome({ env: personEnv({ OFS_HOME: home }) });
    const server = await startUiServer({
      home: reader,
      port: 0,
      webRoot: PAGE_ROOT,
    });
    try {
      const list = await json<TasksResponse>(server.port, "/api/tasks");
      expect(list.tasks.find((t) => t.id === keyed)?.ticket).toBe(KEY);
      expect(list.tasks.find((t) => t.id === plain)?.ticket).toBeUndefined();
      // The list says of each task how it was started, and of the failed one why it failed.
      const by = { kind: "person", name: expect.any(String), via: "cli" };
      expect(list.tasks.map(({ startedBy }) => startedBy)).toEqual([
        { kind: "manual", by },
        { kind: "manual", by },
        { kind: "manual", by },
      ]);
      expect(list.tasks.find((t) => t.id === failed)?.failureReason).toEqual(
        expect.any(String),
      );
      expect(
        list.tasks.find((t) => t.id === keyed)?.failureReason,
      ).toBeUndefined();

      const page = await json<TaskResponse>(server.port, `/api/task/${keyed}`);
      expect(page.task.ticket).toBe(KEY);
      expect(page.task.openGates[0]?.ticket).toBe(KEY);
      const plainPage = await json<TaskResponse>(
        server.port,
        `/api/task/${plain}`,
      );
      expect(plainPage.task.ticket).toBeUndefined();
      expect(plainPage.task.openGates[0]?.ticket).toBeUndefined();

      const inbox = await json<InboxResponse>(server.port, "/api/inbox");
      expect(inbox.open.find((g) => g.taskId === keyed)?.ticket).toBe(KEY);
      expect(
        inbox.open.find((g) => g.taskId === plain)?.ticket,
      ).toBeUndefined();

      const overview = await json<OverviewResponse>(
        server.port,
        "/api/overview",
      );
      expect(overview.gates.find((g) => g.taskId === keyed)?.ticket).toBe(KEY);
      expect(
        overview.gates.find((g) => g.taskId === plain)?.ticket,
      ).toBeUndefined();
      expect(overview.failed.find((t) => t.id === failed)?.ticket).toBe(
        FAILED_KEY,
      );
    } finally {
      await server.close();
      reader.close();
    }
  });
});
