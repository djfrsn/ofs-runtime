// @module-tag ordinary
/**
 * What a person and the agent read of a check that failed because no browser could be started
 * (docs/execution.md): that comes first, before the command and the runner's stack. The output is
 * what Vitest prints of Playwright's own error.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { drive, makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

const STACK = [
  " FAIL  test/browser/page.test.ts > the page",
  "\u001B[31mError\u001B[39m: browserType.launch: Executable doesn't exist at /cache/chromium-1259/chrome",
  "Looks like Playwright was just installed or updated.",
  " ❯ setup test/browser/helpers.ts:104:34",
].join("\n");

/** A stage whose check prints `text` and fails, once: the task fails at that attempt. */
async function failing(text: string) {
  const program = `process.stdout.write(${JSON.stringify(text)}); process.exitCode = 1;\n`;
  const factory = makeFactory({
    name: "browsers",
    root: `${ctx.home}/checkouts/browsers`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "implement",
      stages: {
        implement: {
          worker: "foreman",
          x: {
            maxAttempts: 1,
            checks: [{ name: "pages", run: "node answer.cjs" }],
          },
          to: "end",
        },
      },
    },
  });
  const store = Store.open(factory);
  const agent = new FakeAgent(
    scriptTable([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({}, { files: { "answer.cjs": program } }),
      },
    ]),
  );
  const executor = new Executor({ factory, store, driver: agent });
  const task = executor.createTask("Change the page.");
  const { outcome } = await drive(executor, task.id, []);
  const events = store.events(task.id);
  const ran = events.find((e) => e.type === "check.ran");
  const rejected = events.find((e) => e.type === "output.rejected");
  if (ran?.type !== "check.ran" || rejected?.type !== "output.rejected")
    throw new Error("the check did not fail");
  return {
    outcome,
    output: store.readText(ran.payload.output),
    reason: rejected.payload.reason,
    prompt: agent.calls[1]?.prompt,
  };
}

describe("a failed check", () => {
  it("says first that no browser could be started, then what the runner printed", async () => {
    const { outcome, output, reason, prompt } = await failing(STACK);
    expect(outcome.status).toBe("failed");
    const said =
      "check pages failed: no browser could be started: `node answer.cjs` exited with code 1";
    expect(reason).toBe(said);
    expect(prompt).toContain(said);
    expect(output).toBe(
      `No browser could be started: Executable doesn't exist at /cache/chromium-1259/chrome\n\n${STACK}`,
    );
  });

  it("keeps its words and its output when a browser is not the cause", async () => {
    const text = "FAIL  the browser shows 3 and not 4";
    const { output, reason } = await failing(text);
    expect(reason).toBe(
      "check pages failed: `node answer.cjs` exited with code 1",
    );
    expect(output).toBe(text);
  });
});
