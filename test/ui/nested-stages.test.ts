/** The record of a completed task whose blueprint has a stage that holds other stages (`/api/task/<id>`). */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { json, PAGE_ROOT, startUiServer } from "./helpers.js";

const temp = useTemp();
const FACTORY = "nested-factory";

it("the stage that holds others has its end, after theirs", async () => {
  const home = join(temp("home"), "home");
  const env = personEnv({ OFS_HOME: home });
  const folder = writeFactory(join(temp("factory"), "factory"), {
    name: FACTORY,
    repositories: [],
  });
  writeFileSync(
    join(folder, "factory.yaml"),
    `schemaVersion: "0.2.0"
name: ${FACTORY}
repositories: []
workerDefaults:
  model: test-model
blueprint:
  worker: foreman
  start: { to: build }
  stages:
    build:
      worker: implementer
      outputs: A summary of the change.
      start: { to: implement }
      stages:
        implement:
          worker: implementer
          prompt: Make the change.
          outputs: A summary of the change.
          to: polish
        polish:
          worker: implementer
          prompt: Polish the change.
          outputs: A summary of the change.
          to: end
      to: end
`,
  );
  await registerFactory(folder, { env });
  const done = reply.done({ summary: "done" });
  const drivers = fakeDrivers([
    { kind: "stage", stage: "implement", reply: done },
    { kind: "stage", stage: "polish", reply: done },
  ]);
  const ran = await cli(["run", "make a change", "--factory", FACTORY], {
    home,
    cwd: home,
    driverFactory: drivers.factory,
  });
  expect(ran.code, ran.err).toBe(0);

  const reader = new ReadHome({ env });
  const server = await startUiServer({
    home: reader,
    port: 0,
    webRoot: PAGE_ROOT,
  });
  try {
    const { task } = await json<TaskResponse>(
      server.port,
      `/api/task/${taskIdFrom(ran.out)}`,
    );
    expect(task.status).toBe("completed");
    const [build, implement, polish] = task.stageVisits;
    expect(task.stageVisits.map(({ stage }) => stage)).toEqual([
      "build",
      "implement",
      "polish",
    ]);
    expect(implement?.endedAt).toBeDefined();
    expect(polish?.endedAt).toBeDefined();
    expect(Date.parse(build?.endedAt ?? "")).toBeGreaterThanOrEqual(
      Date.parse(polish?.endedAt ?? ""),
    );
  } finally {
    await server.close();
    reader.close();
  }
});
