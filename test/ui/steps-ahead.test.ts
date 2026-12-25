/**
 * `GET /api/task/<id>/steps-ahead` over a task of its own: from the blueprint the runtime kept
 * for it and from its log. How the steps are read is tested in `steps-walk.test.ts`.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { TaskStepsAheadResponse } from "../../src/ui/server/api/steps-ahead-types.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { http, json, PAGE_ROOT, startUiServer } from "./helpers.js";
import { usePullHome } from "./pull-home.js";

const temp = useTemp();
const pullHome = usePullHome();
const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const stop of stops.splice(0)) await stop();
});

const stepsOf = (port: number, task: string) =>
  json<TaskStepsAheadResponse>(port, `/api/task/${task}/steps-ahead`);

describe("the steps ahead of a task", () => {
  it("are all of its stages before it starts", async () => {
    const home = await pullHome([], []);
    expect(await stepsOf(home.port, home.task)).toEqual({
      steps: [{ stage: "implement" }, { stage: "report" }],
      ends: { kind: "end" },
    });
  });

  it("are those after the stage it is in, from its own blueprint, and none once it has ended", async () => {
    const root = temp("steps");
    const home = join(root, "home");
    const env = personEnv({ OFS_HOME: home });
    const folder = writeFactory(join(root, "factory"), {
      name: "steps-factory",
      repositories: [],
    });
    await registerFactory(folder, { env });
    const started = await cli(
      ["run", "make a change", "--factory", "steps-factory"],
      { home, driverFactory: fakeDrivers(sampleRules()).factory },
    );
    expect(started.code, started.err).toBe(0);
    const task = taskIdFrom(started.out);
    // The factory's own files are not read: the task runs under the copy it started with.
    rmSync(join(folder, "factory.yaml"));
    const reader = new ReadHome({ env });
    const server = await startUiServer({
      home: reader,
      port: 0,
      webRoot: PAGE_ROOT,
    });
    stops.push(async () => {
      await server.close();
      reader.close();
    });
    expect(await stepsOf(server.port, task)).toEqual({
      at: "implement",
      steps: [{ stage: "report" }],
      ends: { kind: "end" },
    });
    const cancelled = await cli(["cancel", task], { home });
    expect(cancelled.code, cancelled.err).toBe(0);
    expect(await stepsOf(server.port, task)).toEqual({
      steps: [],
      ends: { kind: "ended" },
    });
  });

  it("are not said of a task that is not there", async () => {
    const home = await pullHome([], []);
    const reply = await http(home.port, "/api/task/t-none00/steps-ahead");
    expect(reply.status).toBe(404);
  });
});
