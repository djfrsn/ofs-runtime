/** What `GET /api/runner` says of the tasks the runner works on, and of the home (`src/ui/server/api/runner.ts`). */
import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { newEvent } from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { MachineState } from "../../src/runtime/machine.js";
import { FIXTURE_NOW } from "../../src/ui/fixture/make-fixture-home.js";
import type { OverviewResponse } from "../../src/ui/server/api-types.js";
import type { RunnerResponse } from "../../src/ui/server/api/runner-types.js";
import {
  FIXTURE_HOOK_MS,
  idOf,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

/** That many minutes after the fixture's clock. */
const at = (minute: number) => FIXTURE_NOW + minute * 60_000;
const runner = () => json<RunnerResponse>(ui.server.port, "/api/runner");

it("names the home's folder alone, and when a task the runner works on last did something", async () => {
  const home = basename(fixture.manifest.home);
  const offline = await runner();
  expect(offline).toMatchObject({ home, alive: false });
  expect(offline).not.toHaveProperty("lastActivity");

  const entry = ui.home.registered().find((e) => e.name === "storefront");
  if (entry === undefined) throw new Error("the fixture has no storefront");
  const works = idOf(fixture.manifest.tasks, "kickback");
  const other = idOf(fixture.manifest.tasks, "queued");
  /** Writes an event of `task`, as a runner does, at that minute. */
  const writes = (task: string, minute: number) => {
    const store = Store.open(
      { name: entry.name, root: entry.path },
      { env: fixture.env, now: () => at(minute) },
    );
    try {
      store.append(
        task,
        [
          newEvent("error", {
            message: "made up",
            during: "a test",
          }),
        ],
        { runId: rootRunId(task) },
      );
    } finally {
      store.close();
    }
  };
  const machine = MachineState.open(fixture.env, { now: () => FIXTURE_NOW });
  const lock = machine.acquireRuntimeLock();
  try {
    // It runs nothing: there is no activity to tell of.
    const rests = await runner();
    expect(rests).toMatchObject({ home, alive: true, running: 0 });
    expect(rests).not.toHaveProperty("lastActivity");

    const slot = machine.tryAcquireSlot({
      factoryId: entry.id,
      taskId: works,
      limit: 2,
    });
    writes(works, 1);
    // A task the runner does not work on says nothing of the runner.
    writes(other, 5);
    expect(await runner()).toMatchObject({
      running: 1,
      lastActivity: new Date(at(1)).toISOString(),
    });
    // With a config that cannot be read the runner is still said to be alive.
    const file = join(fixture.manifest.home, "config.yaml");
    const config = readFileSync(file, "utf8");
    writeFileSync(file, "limits: [");
    const unread = await runner();
    writeFileSync(file, config);
    expect(unread).toMatchObject({ home, alive: true, running: 1 });
    expect(unread).not.toHaveProperty("lastActivity");
    slot?.release();
    expect(await runner()).not.toHaveProperty("lastActivity");
  } finally {
    lock.held?.release();
    machine.close();
  }
});

it("the overview counts the steps of a runner that hands over, while it is alive, and a stop asks both", async () => {
  const handingOver = async () =>
    (await json<OverviewResponse>(ui.server.port, "/api/overview")).machine
      .handingOver;
  const entry = ui.home.registered().find((e) => e.name === "storefront");
  if (entry === undefined) throw new Error("the fixture has no storefront");
  const machine = MachineState.open(fixture.env, { now: () => FIXTURE_NOW });
  const build = { version: "1.0.0", store: 1, events: 1, beside: 1 };
  const old = machine.acquireRuntimeLock({ build });
  const slot = machine.tryAcquireSlot({
    factoryId: entry.id,
    taskId: idOf(fixture.manifest.tasks, "kickback"),
    limit: 2,
  });
  try {
    expect(await handingOver()).toBeUndefined();
    const actor = { kind: "person", name: "alex", via: "cli" } as const;
    const next = machine.acquireRuntimeLock({
      build: { ...build, version: "2.0.0" },
      takeOver: { actor },
    });
    expect(await handingOver()).toBe(1);
    expect(old.held?.stopAsked()).toBe("after-steps");
    expect(old.held?.stopActor()).toEqual(actor);
    expect(next.held?.stopAsked()).toBeUndefined();
    // A stop from the page asks the runner and the one that hands over to it.
    expect(machine.askToStop("now")).toMatchObject({
      kind: "asked",
      others: [{ pid: process.pid }],
    });
    expect(old.held?.stopAsked()).toBe("now");
    expect(next.held?.stopAsked()).toBe("now");
    old.held?.release();
    expect(await handingOver()).toBeUndefined();
    expect((await runner()).alive).toBe(true);
    next.held?.release();
  } finally {
    slot?.release();
    machine.close();
  }
});
