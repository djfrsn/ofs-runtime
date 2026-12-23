/**
 * The gates of a task that did not open, as the page of a task reads them
 * (`GET /api/task/<id>/closed-gates`, `src/ui/server/api/closed-gates.ts`).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { VisitEvent } from "../../src/numbers/index.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import { closedGateOf } from "../../src/ui/server/api/closed-gates.js";
import type { ClosedGatesResponse } from "../../src/ui/server/api/closed-gates-types.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  sampleRules,
  taskIdFrom,
  writeFactory,
} from "../runtime/helpers.js";
import { http, json, PAGE_ROOT, startUiServer } from "./helpers.js";

const TIME = "2026-12-01T10:00:00.000Z";

const evaluated = (payload: VisitEvent["payload"]): VisitEvent => ({
  type: "gate.evaluated",
  time: TIME,
  stage: "release",
  payload,
});

describe("a gate.evaluated event", () => {
  it("is a closed gate when a command kept it closed, with the command and how it ended", () => {
    expect(
      closedGateOf(
        evaluated({
          gate: "cut",
          open: false,
          how: "openIf",
          command: "test -f build.ok",
          exitCode: 1,
        }),
      ),
    ).toEqual({
      gate: "cut",
      stage: "release",
      how: "openIf",
      command: "test -f build.ok",
      exitCode: 1,
      at: TIME,
    });
  });

  it("says that a command did not exit, and gives a worker's reason as it was written", () => {
    expect(
      closedGateOf(
        evaluated({ gate: "cut", open: false, how: "openIf", command: "x" }),
      )?.exitCode,
    ).toBeNull();
    expect(
      closedGateOf(
        evaluated({
          gate: "scoping",
          open: false,
          how: "model",
          reason: "docs only",
        }),
      ),
    ).toEqual({
      gate: "scoping",
      stage: "release",
      how: "model",
      reason: "docs only",
      at: TIME,
    });
  });

  it("is none when the gate opened, when nothing decided it, and for what this version cannot read", () => {
    for (const payload of [
      { gate: "cut", open: true, how: "openIf", command: "true", exitCode: 0 },
      { gate: "cut", open: true, how: "unconditional" },
      { gate: "cut", open: false, how: "autonomy" },
      { open: false, how: "model" },
      { gate: "cut", how: "model" },
      "not a payload",
    ])
      expect(closedGateOf(evaluated(payload))).toBeUndefined();
    expect(
      closedGateOf({ type: "gate.opened", time: TIME, payload: {} }),
    ).toBeUndefined();
  });
});

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("GET /api/task/<id>/closed-gates", () => {
  it("names the gate a command kept closed in a task that ran past it, and refuses what is no task", async () => {
    const root = mkdtempSync(join(tmpdir(), "ofs-ui-closed-gates-"));
    dirs.push(root);
    const home = join(root, "home");
    const env = personEnv({ OFS_HOME: home });
    await registerFactory(
      writeFactory(join(root, "factory"), {
        name: "closed-gate-factory",
        repositories: [],
        shipGateXOfs: '            openIf:\n              run: "exit 3"\n',
      }),
      { env },
    );
    const started = await cli(
      ["run", "make a change", "--factory", "closed-gate-factory"],
      { home, driverFactory: fakeDrivers(sampleRules()).factory },
    );
    expect(started.code, started.err).toBe(0);
    const id = taskIdFrom(started.out);
    const reader = new ReadHome({ env });
    const server = await startUiServer({
      home: reader,
      port: 0,
      webRoot: PAGE_ROOT,
    });
    try {
      const answer = await json<ClosedGatesResponse>(
        server.port,
        `/api/task/${id}/closed-gates`,
      );
      expect(answer.gates).toEqual([
        {
          gate: "ship",
          stage: "implement",
          how: "openIf",
          command: "exit 3",
          exitCode: 3,
          at: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        },
      ]);
      expect(
        (await http(server.port, "/api/task/t-none0000/closed-gates")).status,
      ).toBe(404);
      expect(
        (await http(server.port, "/api/task/..%2Fx/closed-gates")).status,
      ).toBe(400);
      // The reads that are typed and marked as not served (`checkpoint-types.ts`,
      // `thread-types.ts`, `autonomy-types.ts`) are not served: the day one is, its mark goes.
      for (const path of [
        `/api/task/${id}/checkpoints`,
        `/api/task/${id}/thread`,
        `/api/task/${id}/assessments`,
        "/api/gate/g-none0000/run-until",
        "/api/factory/closed-gate-factory/checkpoints",
        "/api/factory/closed-gate-factory/autonomy",
      ])
        expect((await http(server.port, path)).status, path).toBe(404);
    } finally {
      await server.close();
      reader.close();
    }
  });
});
