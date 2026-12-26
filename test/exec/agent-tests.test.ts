// @module-tag ordinary
/** What agents are told about running tests of their own: `x-ofs.agentTests` (docs/work-pool.md). */
import { afterEach, describe, expect, it } from "vitest";
import { agentTestsNote } from "../../src/exec/agent-tests.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { validateFactory } from "../../src/load/index.js";
import type { JsonObject } from "../../src/model/types.js";
import { Fixture } from "../helpers/fixture.js";
import { makeFactory, useTempHome } from "./helpers.js";

const SHARED =
  "You share this machine with other agents working at the same time. Run the fewest tests that verify your work.";

const ctx = useTempHome();
const made: Fixture[] = [];
afterEach(() => made.splice(0).forEach((f) => f.cleanup()));

const note = (agentTests: JsonObject) =>
  agentTestsNote({ "x-ofs": { agentTests } });

describe("x-ofs.agentTests", () => {
  it("chooses the text, and a prompt of the factory's own replaces it", () => {
    expect(agentTestsNote({})).toBe(SHARED);
    expect(note({ queue: false })).toBe(SHARED);
    expect(note({ queue: true })).toMatch(
      /^You share this machine .* verify your work\. Run tests, builds .* `ofs exec -- <command>`/,
    );
    for (const queue of [false, true]) {
      expect(note({ queue, prompt: "Run `make test`.\n" })).toBe(
        "Run `make test`.",
      );
      expect(note({ queue, prompt: "" })).toBe("");
    }
  });

  it("is on the first prompt of a stage and on the one that asks again", async () => {
    const factory = makeFactory({
      name: "agent-tests",
      root: ctx.home,
      workers: { maker: {} },
      blueprint: {
        worker: "maker",
        start: "make",
        stages: { make: { worker: "maker", to: "end" } },
      },
    });
    const store = Store.open(factory);
    const driver = new FakeAgent(
      scriptTable([
        { attempt: 1, reply: reply.raw("No result block.") },
        { attempt: 2, reply: reply.done({}) },
      ]),
      { sessions: store.sessions },
    );
    const executor = new Executor({ factory, store, driver });
    const task = executor.createTask("Do it.");
    expect((await executor.run(task.id)).status).toBe("completed");
    expect(driver.calls).toHaveLength(2);
    for (const { prompt } of driver.calls) {
      expect(prompt).toContain(`\n${SHARED}\n`);
      expect(prompt).not.toContain("ofs exec");
    }
  });

  it.each([
    [{ queues: true }, "/x-ofs/agentTests/queues"],
    [{ queue: "yes" }, "/x-ofs/agentTests/queue"],
    [{ prompt: 7 }, "/x-ofs/agentTests/prompt"],
  ])("is refused as %j", async (value, pointer) => {
    const f = Fixture.copy("full");
    made.push(f);
    f.set("factory.yaml", ["x-ofs", "agentTests"], value);
    const { diagnostics } = await validateFactory(f.root);
    expect(diagnostics).toMatchObject([{ severity: "error", pointer }]);
  });
});
