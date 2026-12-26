// @module-tag data
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { EVENT_SCHEMA_VERSION } from "../../src/exec/events.js";
import { Executor, type ExecutorOptions } from "../../src/exec/executor.js";
import {
  FakeAgent,
  type FakeScript,
  reply,
  scriptTable,
} from "../../src/exec/fake-agent.js";
import {
  factoryId,
  factoryPaths,
  ofsHome,
  slugify,
  taskWorkspacePath,
} from "../../src/exec/home.js";
import { GATE_ID_PATTERN, TASK_ID_PATTERN } from "../../src/exec/ids.js";
import {
  readTaskLog,
  renderLogJsonl,
  renderLogText,
} from "../../src/exec/log.js";
import {
  INLINE_TEXT_LIMIT,
  SCHEMA_VERSION,
  Store,
} from "../../src/exec/store.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import { makeFactory, useTempHome } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();

/** An executor driven by the sample script, with `env` for the commands it runs when given. */
function sampleExecutor(
  factory: EffectiveFactory,
  store: Store,
  env?: NodeJS.ProcessEnv,
): Executor {
  const options: ExecutorOptions = {
    factory,
    store,
    driver: new FakeAgent(sampleScript()),
  };
  if (env) options.env = env;
  return new Executor(options);
}

/** The JSON text of every event, read from the state database file itself. */
function eventBodies(stateDb: string): string[] {
  const db = new DatabaseSync(stateDb);
  const bodies = db
    .prepare("SELECT body FROM events")
    .all()
    .map((r) => String(r["body"]));
  db.close();
  return bodies;
}

/** One stage whose check prints 2000 lines and fails until the stage wrote `ok.txt`. */
function noisyFactory(): EffectiveFactory {
  return makeFactory({
    name: "noisy",
    root: join(ctx.home, "checkouts", "noisy"),
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "work",
      stages: {
        work: {
          worker: "foreman",
          to: "end",
          x: {
            checks: [
              {
                name: "loud",
                // node, so that sh and cmd.exe (Windows) run it alike.
                run: `node -e "if (require('fs').existsSync('ok.txt')) process.exit(0); console.log(Array(2000).fill('NOISE').join(String.fromCharCode(10))); process.exit(1)"`,
              },
            ],
          },
        },
      },
    },
  });
}

/** A stage agent that writes `ok.txt` on its second attempt only. */
function fixedOnSecondAttempt(): FakeScript {
  return scriptTable([
    { kind: "stage", attempt: 1, reply: reply.done({}) },
    {
      kind: "stage",
      attempt: 2,
      reply: reply.done({}, { files: { "ok.txt": "ok\n" } }),
    },
  ]);
}

describe("home and ids", () => {
  it("derives the factory id from the name and the absolute root", () => {
    const a = factoryId({ name: "My Factory!", root: "/srv/factories/a" });
    expect(a).toMatch(/^my-factory-[0-9a-f]{8}$/);
    expect(
      factoryId({ name: "My Factory!", root: "/srv/factories/b" }),
    ).not.toBe(a);
    expect(slugify("***")).toBe("factory");
    expect(ofsHome({ OFS_HOME: ctx.home })).toBe(ctx.home);
    expect(ofsHome({})).toMatch(/\.ofs$/);
  });

  it("places state and workspaces under OFS_HOME", () => {
    const paths = factoryPaths({ name: "x", root: "/r" });
    expect(paths.stateDb).toBe(
      join(ctx.home, "factories", paths.id, "state.db"),
    );
    expect(taskWorkspacePath(paths, "t-abc234")).toBe(
      join(ctx.home, "factories", paths.id, "workspaces", "t-abc234"),
    );
    expect(() => taskWorkspacePath(paths, "../escape")).toThrow();
  });
});

describe("state store", () => {
  it("migrates to the current schema version and keeps it on reopen", () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    expect(store.schemaVersion()).toBe(SCHEMA_VERSION);
    store.close();
    const again = Store.open(factory);
    expect(again.schemaVersion()).toBe(SCHEMA_VERSION);
    again.close();
    const db = new DatabaseSync(again.paths.stateDb);
    expect(db.prepare("PRAGMA journal_mode").get()?.["journal_mode"]).toBe(
      "wal",
    );
    db.close();
  });

  it("gives short, typeable task and gate ids", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    const executor = sampleExecutor(factory, store);
    const task = executor.createTask("Add a --quiet flag.");
    expect(task.id).toMatch(TASK_ID_PATTERN);
    expect(task.id).toMatch(/^t-[a-hjkmnp-z2-9]{6}$/);
    const { openGates } = await executor.run(task.id);
    expect(openGates[0]?.id).toMatch(GATE_ID_PATTERN);
    expect(openGates[0]?.id).toMatch(/^g-[a-hjkmnp-z2-9]{6}$/);
    store.close();
  });
});

describe("event log", () => {
  it("rejects UPDATE and DELETE on the event table", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    const executor = sampleExecutor(factory, store);
    executor.createTask("Add a --quiet flag.");
    const file = store.paths.stateDb;
    store.close();
    const db = new DatabaseSync(file);
    expect(() => db.prepare("UPDATE events SET type = 'x'").run()).toThrow(
      /append-only/,
    );
    expect(() => db.prepare("DELETE FROM events").run()).toThrow(/append-only/);
    expect(
      db.prepare("SELECT COUNT(*) AS n FROM events").get()?.["n"],
    ).toBeGreaterThan(0);
    db.close();
  });

  it("writes structured envelopes with a stable schema", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory, {
      now: () => Date.UTC(2026, 0, 2, 3, 4, 5),
    });
    const executor = sampleExecutor(factory, store);
    const task = executor.createTask("Add a --quiet flag.");
    await executor.run(task.id);
    const events = readTaskLog(store, task.id);
    for (const e of events) {
      expect(e.schemaVersion).toBe(EVENT_SCHEMA_VERSION);
      expect(e.id).toMatch(/^e-[a-z0-9]{10}$/);
      expect(e.time).toBe("2026-01-02T03:04:05.000Z");
      expect(e.factoryId).toBe(store.factoryId);
      expect(e.taskId).toBe(task.id);
      expect(e.runId).toMatch(new RegExp(`^${task.id}/`));
    }
    const seqs = events.map((e) => e.seq);
    expect(seqs).toEqual(seqs.toSorted((a, b) => a - b));
    // Stage events carry the worker, its adapter and model; child runs have their own run id.
    const review = events.find(
      (e) => e.type === "stage.started" && e.stage === "review",
    );
    expect(review).toMatchObject({
      worker: "critic",
      adapter: "fake",
      model: "fake-model-1",
      runId: `${task.id}/review@1`,
    });
    const implement = events.find(
      (e) => e.type === "stage.started" && e.stage === "implement",
    );
    expect(implement?.runId).toBe(`${task.id}/build@1`);
    expect(
      events.find((e) => e.type === "stage.started" && e.stage === "assess")
        ?.runId,
    ).toBe(`${task.id}/root`);
    // Edge choices list every option they were chosen from.
    const start = events.find(
      (e) => e.type === "edge.chosen" && e.payload.from === "start",
    );
    expect(start?.payload).toMatchObject({
      how: "model",
      choice: 1,
      options: [{ to: "assess" }, { to: "answer" }],
    });
    // Checks: command, exit code, duration, digest and where the output is.
    const check = events.find((e) => e.type === "check.ran");
    expect(check?.payload).toMatchObject({
      command: "test -f change.txt",
      exitCode: 0,
      passed: true,
    });
    if (check?.type === "check.ran") {
      expect(check.payload.durationMs).toBeGreaterThanOrEqual(0);
      expect(check.payload.output.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(check.payload.output.blob).toBe(
        `blobs/${check.payload.output.sha256}`,
      );
      expect(store.readText(check.payload.output)).toBe("");
    }
    // Plain-folder workspaces are not git work trees.
    expect(review?.type === "stage.started" && review.payload.headCommit).toBe(
      null,
    );

    const jsonl = renderLogJsonl(events).trimEnd().split("\n");
    expect(jsonl).toHaveLength(events.length);
    expect(JSON.parse(jsonl[0] ?? "{}")).toEqual(events[0]);
    expect(renderLogText(events)).toContain(
      "2026-01-02T03:04:05.000Z #1 task created",
    );
    store.close();
  });

  it("keeps long texts in content-addressed blobs with an excerpt", () => {
    const store = Store.open(sampleFactory(ctx.home));
    const short = store.putText("hello");
    expect(short).toMatchObject({ text: "hello", size: 5 });
    expect(short.blob).toBeUndefined();
    const long = "x".repeat(INLINE_TEXT_LIMIT) + "TAIL";
    const ref = store.putText(long);
    expect(ref.text).toBeUndefined();
    expect(ref.excerpt?.tail.endsWith("TAIL")).toBe(true);
    expect(readFileSync(join(store.paths.dir, ref.blob ?? ""), "utf8")).toBe(
      long,
    );
    expect(store.readText(ref)).toBe(long);
    expect(() =>
      store.readText({ sha256: "x", size: 1, blob: "../state.db" }),
    ).toThrow();
    store.close();
  });

  it("keeps long check output out of event bodies, reachable by digest", async () => {
    const factory = noisyFactory();
    const store = Store.open(factory);
    const agent = new FakeAgent(fixedOnSecondAttempt());
    const executor = new Executor({ factory, store, driver: agent });
    const task = executor.createTask("Be loud.");
    expect((await executor.run(task.id)).status).toBe("completed");
    const output = "NOISE\n".repeat(2000);
    const bodies = eventBodies(store.paths.stateDb);
    const needle = JSON.stringify("NOISE\n".repeat(100)).slice(1, -1); // as it would appear in a JSON body
    expect(bodies.some((b) => b.includes(needle))).toBe(false);
    expect(Math.max(...bodies.map((b) => b.length))).toBeLessThan(8000);
    const check = store.events(task.id).find((e) => e.type === "check.ran");
    expect(
      check?.type === "check.ran" && store.readText(check.payload.output),
    ).toBe(output);
    // The retry prompt that carried the output is a blob too, and the agent got it in full.
    expect(agent.calls[1]?.prompt).toContain(output.slice(-600));
    store.close();
  });

  it("never writes environment values into the log", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    const secret = "value-that-must-stay-out-of-the-log";
    const executor = sampleExecutor(factory, store, {
      OFS_TEST_SECRET: secret,
    });
    const task = executor.createTask("Add a --quiet flag.");
    await executor.run(task.id);
    expect(JSON.stringify(store.allEvents())).not.toContain(secret);
    expect(JSON.stringify(store.allEvents())).not.toContain("OFS_TEST_SECRET");
    store.close();
  });
});
