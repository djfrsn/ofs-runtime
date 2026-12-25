/**
 * The control room's trigger routes (docs/ui.md): a factory's poll triggers and one trigger's
 * polls, the same data `ofs triggers` prints, answered to a GET from a home opened read-only.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { MachineState } from "../../src/runtime/machine.js";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  FactoryTriggersResponse,
  OverviewResponse,
  TasksResponse,
  TriggerPollsResponse,
} from "../../src/ui/server/api-types.js";
import { homeEnv } from "../mcp/helpers.js";
import {
  cli,
  fakeDrivers,
  makeRepo,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { http, json, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();

const LIST = `import { readFileSync } from "node:fs";
process.stdout.write(readFileSync(new URL("items.jsonl", import.meta.url), "utf8"));
`;

describe("GET /api/factory/<id>/triggers (AC6)", () => {
  it("answers with each trigger's last poll and next due time, and one trigger's polls newest first", async () => {
    const home = temp("home");
    const repo = makeRepo(
      join(temp("app"), "demo-app"),
      "git@github.com:example/demo-app.git",
    );
    const dir = writeFactory(temp("factory"), {
      name: "trigger-factory",
      repositories: [{ owner: "example", name: "demo-app" }],
    });
    writeFileSync(join(dir, "list.mjs"), LIST);
    mkdirSync(join(dir, "automations", "inbox"), { recursive: true });
    writeFileSync(
      join(dir, "automations", "inbox", "automation.md"),
      `---\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "*/5 * * * *"\nx-ofs:\n  poll:\n    run: node list.mjs\n---\nWork on an item.\n`,
    );
    const entry = await registerFactory(dir, {
      env: homeEnv(home),
      checkouts: { "example/demo-app": repo },
    });
    const drivers = fakeDrivers();
    let now = Date.parse("2026-03-04T10:00:30Z");
    const clock = () => now;
    const start = async () => {
      const r = await cli(["start", "--drain"], {
        home,
        driverFactory: drivers.factory,
        runtime: { now: clock, pollMs: 1 },
      });
      expect(r.code, r.out + r.err).toBe(0);
    };
    writeFileSync(
      join(dir, "items.jsonl"),
      `${JSON.stringify({ key: "a", request: "Do a." })}\n`,
    );
    await start();
    now += 5 * 60_000;
    await start();
    now += 5 * 60_000;
    await start();

    const machine = MachineState.open(homeEnv(home), { now: clock });
    const lock = machine.acquireRuntimeLock();
    const read = new ReadHome({ env: homeEnv(home), now: clock });
    const server = await startUiServer({
      home: read,
      port: 0,
      webRoot: PAGE_ROOT,
      now: clock,
      offsetMinutes: () => 0,
      pollMs: 100,
    });
    try {
      const port = server.port;
      const id = entry.factory.id;
      const list = await json<FactoryTriggersResponse>(
        port,
        `/api/factory/${id}/triggers`,
      );
      expect(list).toMatchObject({
        now: "2026-03-04T10:10:30.000Z",
        polling: true,
        factory: { id, name: "trigger-factory" },
        triggers: [
          {
            automation: "inbox",
            schedule: ["*/5 * * * *"],
            nextDue: "2026-03-04T10:15:00.000Z",
            lastPoll: {
              at: "2026-03-04T10:10:30.000Z",
              result: "ok",
              items: 1,
              new: 0,
            },
          },
        ],
      });

      const polls = await json<TriggerPollsResponse>(
        port,
        `/api/factory/${id}/triggers/inbox?limit=5`,
      );
      expect(polls.total).toBe(2);
      expect(polls.polls.map((p) => p.at)).toEqual([
        "2026-03-04T10:10:30.000Z",
        "2026-03-04T10:05:30.000Z",
      ]);
      expect(polls.polls[1]?.started).toEqual([
        { key: "a", taskId: expect.stringMatching(/^t-/) },
      ]);

      // The overview says of the task at its gate that this trigger started it, and for what.
      const overview = await json<OverviewResponse>(port, "/api/overview");
      expect(overview.gates.map(({ startedBy }) => startedBy)).toEqual([
        { kind: "trigger", automation: "inbox", key: "a" },
      ]);
      // And so does the list of tasks.
      const tasks = await json<TasksResponse>(port, "/api/tasks");
      expect(tasks.tasks.map(({ startedBy }) => startedBy)).toEqual([
        { kind: "trigger", automation: "inbox", key: "a" },
      ]);
      expect(overview.factories[0]?.lastTaskAt).toBe(
        "2026-03-04T10:05:30.000Z",
      );

      const missing = await http(port, `/api/factory/${id}/triggers/nope`);
      expect(missing.status).toBe(404);
      expect(missing.body).toContain(
        "nope is no automation; the automations: inbox",
      );
      const post = await http(port, `/api/factory/${id}/triggers`, {
        method: "POST",
      });
      expect(post.status).not.toBe(200);
    } finally {
      await server.close();
      read.close();
      lock.held?.release();
      machine.close();
    }
  });
});
