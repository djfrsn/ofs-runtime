/**
 * How far an answer at an open gate can send its task, as the answer form reads it
 * (`GET /api/gate/<id>/run-until`, `src/ui/server/api/run-until.ts`). The ways themselves are
 * tested where they are made (`test/exec/run-to-plan.test.ts`).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { RunUntilResponse } from "../../src/ui/server/api/checkpoint-types.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  personEnv,
  sampleRules,
  writeFactory,
} from "../runtime/helpers.js";
import { http, json, PAGE_ROOT, startUiServer } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("GET /api/gate/<id>/run-until", () => {
  it("gives each answer of an open gate its ways, says so for a gate that is answered, and refuses what is no gate", async () => {
    const root = mkdtempSync(join(tmpdir(), "ofs-ui-run-until-"));
    dirs.push(root);
    const home = join(root, "home");
    const env = personEnv({ OFS_HOME: home });
    await registerFactory(
      writeFactory(join(root, "factory"), {
        name: "run-until-factory",
        repositories: [],
      }),
      { env },
    );
    const drivers = fakeDrivers(sampleRules()).factory;
    const started = await cli(
      ["run", "make a change", "--factory", "run-until-factory"],
      { home, driverFactory: drivers },
    );
    expect(started.code, started.err).toBe(0);
    const gate = gateIdFrom(started.out);
    const reader = new ReadHome({ env });
    const server = await startUiServer({
      home: reader,
      port: 0,
      webRoot: PAGE_ROOT,
    });
    try {
      const path = `/api/gate/${gate}/run-until`;
      const answer = await json<RunUntilResponse>(server.port, path);
      // The factory has no checkpoint and delivers nothing: the next stage is all an answer can name.
      const way = {
        without: { steps: [{ name: "report", kind: "stage", does: "runs" }] },
        targets: [
          {
            to: "next",
            kind: "next",
            steps: [{ name: "report", kind: "stage", does: "stops" }],
          },
        ],
      };
      expect(answer).toEqual({
        gate: "ship",
        answers: [
          { choice: "approve", ...way },
          { choice: "reject", ...way },
        ],
      });
      expect(JSON.stringify(answer)).not.toContain(root);
      expect(
        (await http(server.port, "/api/gate/g-none0000/run-until")).status,
      ).toBe(404);
      expect(
        (await http(server.port, "/api/gate/..%2Fx/run-until")).status,
      ).toBe(400);
      const done = await cli(["answer", gate, "approve", "--no-run"], {
        home,
        driverFactory: drivers,
      });
      expect(done.code, done.err).toBe(0);
      expect(await json<RunUntilResponse>(server.port, path)).toEqual({
        gate: "ship",
        none: "This gate is answered.",
        answers: [],
      });
    } finally {
      await server.close();
      reader.close();
    }
  });
});
