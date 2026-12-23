/**
 * `GET /api/bench-estimate`: what earlier trials of a suite took and cost, for the form that plans a
 * run. Over the fixture home, whose docs factory ran its `smoke` suite once with the scripted agent.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BenchEstimateResponse } from "../../src/ui/server/api/bench-estimate-types.js";
import type { MeasureResponse } from "../../src/ui/server/api-types.js";
import {
  FIXTURE_HOOK_MS,
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;
let docs: string;
beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
  docs = fixture.manifest.factories["docs"]?.id ?? "";
}, FIXTURE_HOOK_MS);
afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const estimate = (query: string) =>
  json<BenchEstimateResponse>(ui.server.port, `/api/bench-estimate${query}`);

describe("what earlier trials of a suite took", () => {
  it("has a cell for each task and configuration that ran, with means of what its trials recorded and nothing made up", async () => {
    const answer = await estimate(`?factory=${docs}&suite=smoke`);
    expect(answer.suite).toBe("smoke");
    expect(answer.runs).toBeGreaterThan(0);
    const measure = await json<MeasureResponse>(
      ui.server.port,
      `/api/measure?factory=${docs}`,
    );
    const ran = (measure.run?.cells ?? []).flatMap((cell) =>
      cell.trials
        .filter((trial) => trial.ran)
        .map(() => `${cell.configuration}/${cell.task}`),
    );
    expect(ran.length).toBeGreaterThan(0);
    expect(
      answer.cells
        .map((cell) => `${cell.configuration}/${cell.task}`)
        .toSorted(),
    ).toEqual([...new Set(ran)].toSorted());
    for (const cell of answer.cells) {
      expect(cell.trials).toBeGreaterThan(0);
      // A cost is a mean of costs that were reported, and null where none was.
      expect(cell.costUsd === null).toBe(cell.costReported === 0);
      if (cell.durationMs !== null)
        expect(cell.durationMs).toBeGreaterThanOrEqual(0);
    }
  });

  it("has no cell for a suite that never ran, and refuses a factory that is not there and a request that names no suite", async () => {
    const none = await estimate(`?factory=${docs}&suite=never-run`);
    expect(none).toMatchObject({ runs: 0, cells: [] });
    const { port } = ui.server;
    expect((await http(port, "/api/bench-estimate?suite=smoke")).status).toBe(
      404,
    );
    expect(
      (await http(port, `/api/bench-estimate?factory=${docs}`)).status,
    ).toBe(400);
    expect(
      (await http(port, "/api/bench-estimate?factory=nobody&suite=smoke"))
        .status,
    ).toBe(404);
  });
});
