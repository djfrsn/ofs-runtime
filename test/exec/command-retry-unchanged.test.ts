/**
 * `x-ofs.run.retry.unchangedSeconds` (docs/execution.md, D-progress-wait-1): a wait that ends when
 * what the command says it waits for stands still, and goes on while it changes.
 *
 * Deterministic: the command copies its answer from a file the test writes, and time comes from a
 * fake clock the store is opened with. Nothing sleeps.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import { validateFactory } from "../../src/load/index.js";
import type { JsonObject } from "../../src/model/types.js";
import { Fixture } from "../helpers/fixture.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** One task that waits, looked at every 30 seconds of a clock the test moves. */
function waiting(limits: JsonObject) {
  const answer = join(ctx.home, "answer.json");
  const effective = makeFactory({
    name: "unchanged",
    root: `${ctx.home}/checkouts/unchanged`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "measure",
      stages: {
        measure: {
          worker: "foreman",
          prompt: "The command says what it waits for.",
          x: {
            run: {
              shell: "sh",
              command: 'cp "$ANSWER" "$OFS_OUTPUTS_FILE"; exit 75',
              env: { ANSWER: answer },
              exitCodes: { 0: "success", 75: "retry" },
              retry: { intervalSeconds: 30, ...limits },
            },
          },
          to: "end",
        },
      },
    },
  });
  let now = 1_700_000_000_000;
  const open = () => {
    const store = Store.open(effective, { now: () => now });
    const driver = new FakeAgent(scriptTable([]), { sessions: store.sessions });
    return {
      store,
      executor: new Executor({ factory: effective, store, driver }),
    };
  };
  let process = open();
  const { id } = process.executor.createTask("Wait.");
  return {
    /** Runs the command now, which says `line` (nothing when left out); 30 s pass after it. */
    look: async (line?: string) => {
      writeFileSync(answer, JSON.stringify({ waiting: line }));
      const outcome = await process.executor.run(id);
      now += 30_000;
      return outcome;
    },
    /** The runner stops, and another one starts. */
    restart: () => {
      process.store.close();
      process = open();
    },
    retry: () => retryTask(process.store, id, { by: "person", channel: "cli" }),
    waits: () => process.store.eventsOf(id, ["command.retry_scheduled"]),
    close: () => process.store.close(),
  };
}

describe("a wait bounded by unchangedSeconds", () => {
  it("goes on for as long as the line changes", async () => {
    const task = waiting({ unchangedSeconds: 60 });
    for (let position = 10; position > 0; position -= 1)
      expect((await task.look(`position ${position}`)).status).toBe(
        "waiting_retry",
      );
    expect(task.waits()).toHaveLength(10);
    expect(task.waits()[0]?.payload.unchangedSeconds).toBe(60);
    task.close();
  });

  it("fails the task when the line has stood for that long, naming the bound, the time and the line", async () => {
    const task = waiting({ unchangedSeconds: 60 });
    await task.look("position 2");
    await task.look("position 2");
    // A change starts the count again, and so does a line that comes back.
    await task.look("position 1");
    await task.look("position 2");
    expect((await task.look("position 2")).status).toBe("waiting_retry");
    const ended = await task.look("position 2");
    expect(ended.status).toBe("failed");
    expect(ended.failureReason).toBe(
      'stage measure stopped waiting after 6 runs over 150s: what the command waits for has not changed for 60s, and x-ofs.run.retry.unchangedSeconds is 60; the last run ended with exit code 75; the last line was "position 2"',
    );
    task.close();
  });

  it("counts a command that never says what it waits for as unchanged", async () => {
    const task = waiting({ unchangedSeconds: 60 });
    await task.look();
    await task.look();
    const ended = await task.look();
    expect(ended.status).toBe("failed");
    expect(ended.failureReason).toContain("did not say what it waits for");
    task.close();
  });

  it("ends at timeoutSeconds although the line changes, and names that bound", async () => {
    const task = waiting({ unchangedSeconds: 60, timeoutSeconds: 100 });
    await task.look("position 4");
    await task.look("position 3");
    await task.look("position 2");
    const ended = await task.look("position 1");
    expect(ended.status).toBe("failed");
    expect(ended.failureReason).toContain(
      "past x-ofs.run.retry.timeoutSeconds 100;",
    );
    expect(ended.failureReason).toContain('the last line was "position 1"');
    expect(ended.failureReason).not.toContain("unchangedSeconds");
    task.close();
  });

  it("counts from the recorded change after a restart, and from zero after `ofs retry`", async () => {
    const task = waiting({ unchangedSeconds: 60 });
    await task.look("position 3");
    await task.look("position 2");
    await task.look("position 2");
    task.restart();
    const ended = await task.look("position 2");
    expect(ended.status).toBe("failed");
    expect(ended.failureReason).toContain("has not changed for 60s");

    task.retry();
    expect((await task.look("position 2")).status).toBe("waiting_retry");
    expect((await task.look("position 2")).status).toBe("waiting_retry");
    expect((await task.look("position 2")).status).toBe("failed");
    task.close();
  });
});

/** What `ofs validate` says of a stage that waits within `limits`. */
async function said(limits: JsonObject): Promise<string[]> {
  const fixture = Fixture.copy("full");
  try {
    fixture.set("factory.yaml", ["blueprint", "stages", "wrapup", "x-ofs"], {
      run: {
        shell: "sh",
        command: "report",
        exitCodes: { 0: "success", 75: "retry" },
        retry: { intervalSeconds: 30, ...limits },
      },
    });
    const { diagnostics } = await validateFactory(fixture.root, {});
    return diagnostics.map((d) => d.message);
  } finally {
    fixture.cleanup();
  }
}

describe("what validation says of the bounds of a wait", () => {
  it("names unchangedSeconds in its sentence", async () => {
    expect(await said({ unchangedSeconds: 0 })).toEqual([
      "x-ofs.run.retry.unchangedSeconds must be a whole number of seconds, at least 1",
    ]);
    expect(await said({})).toEqual([
      expect.stringMatching(
        /^x-ofs\.run\.retry needs at least one of maxRuns .*timeoutSeconds .*unchangedSeconds /,
      ),
    ]);
  });
});
