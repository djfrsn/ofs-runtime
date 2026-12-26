/**
 * The control room on a home that does not exist, an empty one, and one with a factory registered
 * but never run: it shows the next steps, creates nothing, and never calls such a factory a problem.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  InboxResponse,
  MeasureResponse,
  OverviewResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import { json, PAGE_ROOT, startUiServer } from "./helpers.js";

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function overviewOf(
  home: string,
  readOnly = true,
): Promise<{
  overview: OverviewResponse;
  tasks: TasksResponse;
  inbox: InboxResponse;
  measure: MeasureResponse;
}> {
  const reader = new ReadHome({ env: { ...process.env, OFS_HOME: home } });
  const server = await startUiServer({
    home: reader,
    port: 0,
    webRoot: PAGE_ROOT,
    readOnly,
  });
  try {
    return {
      overview: await json<OverviewResponse>(server.port, "/api/overview"),
      tasks: await json<TasksResponse>(server.port, "/api/tasks"),
      inbox: await json<InboxResponse>(server.port, "/api/inbox"),
      measure: await json<MeasureResponse>(server.port, "/api/measure"),
    };
  } finally {
    await server.close();
    reader.close();
  }
}

describe("an empty or fresh home", () => {
  it("a home that does not exist: empty overview, and the folder is still not there", async () => {
    const root = mkdtempSync(join(tmpdir(), "ofs-ui-empty-"));
    dirs.push(root);
    const home = join(root, "home");
    const { overview, tasks, inbox, measure } = await overviewOf(home);
    expect(overview.registered).toBe(0);
    expect(overview.factories).toEqual([]);
    expect(overview.problems).toEqual([]);
    expect(tasks.tasks).toEqual([]);
    expect(inbox.open).toEqual([]);
    expect(inbox.answered).toEqual([]);
    expect(inbox.answeredTotal).toBe(0);
    expect(inbox.answeredNext).toBeUndefined();
    // Nothing has been measured: no scorer, no run, and no run to show.
    expect(measure.scorers).toEqual([]);
    expect(measure.runs).toEqual([]);
    expect(measure.run).toBeUndefined();
    expect(measure.runProblem).toBeUndefined();
    expect(existsSync(home)).toBe(false);
  });

  it("an empty home stays empty", async () => {
    const home = mkdtempSync(join(tmpdir(), "ofs-ui-empty-"));
    dirs.push(home);
    const { overview } = await overviewOf(home);
    expect(overview.registered).toBe(0);
    expect(readdirSync(home)).toEqual([]);
    // A server that may act adds the record of its own memory (docs/telemetry.md), and no more.
    await overviewOf(home, false);
    expect(readdirSync(home)).toEqual(["telemetry.db"]);
  });

  it("a factory registered but never run: a card with zero tasks, not a problem; no state store is created", async () => {
    const root = mkdtempSync(join(tmpdir(), "ofs-ui-fresh-"));
    dirs.push(root);
    const home = join(root, "home");
    const factory = join(root, "factory");
    mkdirSync(join(factory, "workers", "foreman"), { recursive: true });
    writeFileSync(
      join(factory, "factory.yaml"),
      stringify({
        schemaVersion: "0.2.0",
        name: "fresh",
        description: "Never run.",
        repositories: [],
        workerDefaults: { model: "fixture-model" },
        blueprint: {
          worker: "foreman",
          start: { to: "only" },
          stages: {
            only: {
              worker: "foreman",
              prompt: "Do it.",
              outputs: "Done.",
              to: "end",
            },
          },
        },
      }),
    );
    writeFileSync(
      join(factory, "workers", "foreman", "worker.md"),
      "---\nworkerRole: foreman\n---\nYou run it.\n",
    );
    const { factory: entry } = await registerFactory(factory, {
      env: { ...process.env, OFS_HOME: home },
    });
    const stateDb = join(home, "factories", entry.id, "state.db");
    const existed = existsSync(stateDb);
    const { overview, measure } = await overviewOf(home);
    expect(overview.registered).toBe(1);
    expect(overview.problems).toEqual([]);
    // A factory with no state folder yet has no scorer and no benchmark run, and is no problem.
    expect(measure.scorers).toEqual([]);
    expect(measure.runs).toEqual([]);
    expect(measure.factories.map((f) => f.name)).toEqual(["fresh"]);
    expect(overview.factories.map((f) => [f.name, f.counts])).toEqual([
      [
        "fresh",
        {
          queued: 0,
          running: 0,
          waiting_gate: 0,
          waiting_retry: 0,
          completed: 0,
          failed: 0,
          cancelled: 0,
        },
      ],
    ]);
    expect(existsSync(stateDb)).toBe(existed);
  });
});
