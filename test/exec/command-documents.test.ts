/**
 * The documents of a command stage (`x-ofs.documents` beside `x-ofs.run`, docs/execution.md):
 * attached when the command ended the stage, once whatever crashed in between, not for a run that
 * asks to be run again, and left out with the reason, the task going on, when a file breaks a
 * rule. Deterministic: `sh` one-liners in a scratch `OFS_HOME`, and a clock the test moves.
 */
import { describe, expect, it } from "vitest";
import {
  documentContent,
  documentsLeftOut,
  storedDocuments,
} from "../../src/documents/log.js";
import { SimulatedCrash } from "../../src/exec/errors.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import { DirectoryWorkspaces } from "../../src/exec/workspace.js";
import type { Json, JsonObject } from "../../src/model/types.js";
import {
  commandExecutor,
  commandFactory,
  runCommandStage,
} from "./command-run.js";
import { useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** Longer than a dead runner's lease, so the next executor takes the task over. */
const LEASE_OVER = 10 * 60_000;

const REPORT = "printf '<title>The size</title><h1>3 files</h1>' > report.html";
const LISTED: JsonObject = { documents: [{ path: "report.html" }] };

const ofDocuments = (events: readonly OfsEvent[]) =>
  events.filter((e) => e.type.startsWith("document."));

const types = (events: readonly OfsEvent[]) =>
  ofDocuments(events).map((e) => e.type);

/** A task of the factory over a clock the test moves. */
function opened(spec: JsonObject) {
  const effective = commandFactory(ctx.home, spec, LISTED);
  let now = 1_700_000_000_000;
  const store = Store.open(effective, { now: () => now });
  const task = commandExecutor(effective, store).createTask("Measure it.");
  return {
    effective,
    store,
    id: task.id,
    tick: (ms: number) => {
      now += ms;
    },
    /** Goes on with the task as a new runner does. */
    goOn: () => commandExecutor(effective, store).run(task.id),
  };
}

/** Workspaces whose commit of the command stage's work is where the runner dies, once. */
class DiesAtCommit extends DirectoryWorkspaces {
  private died = false;

  commit({ message }: { message: string }): Promise<[]> {
    if (this.died || !message.startsWith("ofs: measure"))
      return Promise.resolve([]);
    this.died = true;
    return Promise.reject(
      new SimulatedCrash("killed after the command ended, nothing recorded"),
    );
  }
}

describe("the documents of a command stage", () => {
  it("attaches what the command wrote, by that stage and visit, before the stage ends", async () => {
    const run = await runCommandStage(
      ctx.home,
      { shell: "sh", command: REPORT },
      LISTED,
    );
    expect(run.failureReason).toBeUndefined();
    expect(run.status).toBe("completed");
    const [document, ...others] = storedDocuments(run.store, run.taskId);
    expect(others).toEqual([]);
    expect(document).toMatchObject({
      name: "report.html",
      title: "The size",
      kind: "html",
      version: 1,
      by: { kind: "stage", stage: "measure", visit: 1 },
    });
    expect(document && documentContent(run.store, document)).toContain(
      "<h1>3 files</h1>",
    );
    const order = run.events
      .filter((e) => e.stage === "measure")
      .map((e) => e.type);
    expect(order.indexOf("command.ended")).toBeLessThan(
      order.indexOf("document.attached"),
    );
    expect(order.indexOf("document.attached")).toBeLessThan(
      order.indexOf("stage.ended"),
    );
    expect(documentsLeftOut(run.store, run.taskId)).toEqual([]);
    run.store.close();
  });

  it("attaches nothing for a command that fails the task", async () => {
    const run = await runCommandStage(
      ctx.home,
      { shell: "sh", command: `${REPORT}; exit 2` },
      LISTED,
    );
    expect(run.status).toBe("failed");
    expect(ofDocuments(run.events)).toEqual([]);
    run.store.close();
  });
});

describe("a runner killed between the command's end and the record of its document", () => {
  it.each([
    ["the command may be run again (rerun)", true],
    ["a person retries the task", false],
  ])("attaches it exactly once when %s", async (_how, rerun) => {
    const t = opened({ shell: "sh", command: REPORT, rerun });
    const dying = commandExecutor(t.effective, t.store, {
      workspaces: new DiesAtCommit(),
    });
    await expect(dying.run(t.id)).rejects.toThrow(SimulatedCrash);
    // Neither the end of the command nor the document is in the log: they are one step.
    expect(
      t.store.eventsOf(t.id, ["command.ended", "document.attached"]),
    ).toEqual([]);
    t.tick(LEASE_OVER);
    if (!rerun) {
      expect((await t.goOn()).status).toBe("failed");
      expect(types(t.store.events(t.id))).toEqual([]);
      retryTask(t.store, t.id, { by: "person", channel: "cli" });
      t.tick(LEASE_OVER);
    }
    expect((await t.goOn()).status).toBe("completed");
    expect(types(t.store.events(t.id))).toEqual(["document.attached"]);
    t.store.close();
  });

  it("attaches it exactly once when the runner is killed right after the step", async () => {
    const t = opened({ shell: "sh", command: REPORT });
    const dying = commandExecutor(t.effective, t.store, {
      onStep: () => {
        if (t.store.eventsOf(t.id, ["document.attached"]).length > 0)
          throw new SimulatedCrash("killed after the step that attached it");
      },
    });
    await expect(dying.run(t.id)).rejects.toThrow(SimulatedCrash);
    t.tick(LEASE_OVER);
    expect((await t.goOn()).status).toBe("completed");
    expect(types(t.store.events(t.id))).toEqual(["document.attached"]);
    t.store.close();
  });
});

describe("a command that asks to be run again later", () => {
  it("attaches nothing for that run, and the document of the run that ends the stage", async () => {
    const t = opened({
      shell: "sh",
      command: `if [ -f report.html ]; then printf '<title>Second</title>' > report.html; else printf '<title>First</title>' > report.html; exit 75; fi`,
      exitCodes: { 0: "success", 75: "retry" },
      retry: { intervalSeconds: 30, maxRuns: 5 },
    });
    expect((await t.goOn()).status).toBe("waiting_retry");
    expect(ofDocuments(t.store.events(t.id))).toEqual([]);
    t.tick(30_000);
    expect((await t.goOn()).status).toBe("completed");
    expect(
      storedDocuments(t.store, t.id).map((d) => [d.title, d.version]),
    ).toEqual([["Second", 1]]);
    t.store.close();
  });
});

describe("a listed file that cannot be attached", () => {
  /** Runs a command stage that lists `documents`; the task must complete whatever they are. */
  async function completed(command: string, documents: Json) {
    const run = await runCommandStage(
      ctx.home,
      { shell: "sh", command },
      { documents },
    );
    expect(run.failureReason).toBeUndefined();
    expect(run.status).toBe("completed");
    const left = documentsLeftOut(run.store, run.taskId);
    const names = storedDocuments(run.store, run.taskId).map((d) => d.name);
    run.store.close();
    return { events: ofDocuments(run.events), left, names };
  }

  it("is logged with its rule, the others are attached and the task goes on", async () => {
    const { events, left, names } = await completed(
      `head -c 2097153 /dev/zero > big.md; echo x > chart.pdf; ${REPORT}`,
      [
        { path: "gone.md" },
        { path: "big.md" },
        { path: "../outside.md" },
        { path: "chart.pdf" },
        { path: "report.html" },
        { path: "report.html" },
      ],
    );
    expect(names).toEqual(["report.html"]);
    expect(events.map((e) => e.type)).toEqual([
      "document.not_found",
      "document.refused",
      "document.refused",
      "document.refused",
      "document.refused",
      "document.attached",
    ]);
    // The same is what a person is shown: each file, the stage and visit, and why.
    expect(left.map((one) => [one.stage, one.visit, one.path])).toEqual([
      ["measure", 1, "gone.md"],
      ["measure", 1, "big.md"],
      ["measure", 1, "../outside.md"],
      ["measure", 1, "chart.pdf"],
      ["measure", 1, "report.html"],
    ]);
    expect(left.map((one) => one.reason)).toEqual([
      expect.stringContaining("no such file was there"),
      expect.stringContaining("is 2097153 bytes, and a document is at most"),
      expect.stringContaining("holds a `..` segment"),
      expect.stringContaining(".html, .htm, .md, .txt"),
      expect.stringContaining("is given twice"),
    ]);
  });

  // Making a symlink needs a privilege on Windows, and it has no file modes; root reads all.
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "is left out when it is a link out of the folder, or may not be read",
    async () => {
      const { left, names } = await completed(
        `echo secret > ../secret.md; ln -s ../secret.md link.md; echo x > shut.md; chmod 000 shut.md; ${REPORT}`,
        [{ path: "link.md" }, { path: "shut.md" }, { path: "report.html" }],
      );
      expect(names).toEqual(["report.html"]);
      expect(left.map((one) => one.reason)).toEqual([
        expect.stringContaining("reaches a file outside that folder"),
        "shut.md is there and cannot be read",
      ]);
    },
  );

  it("is left out when it would take the task over 8 MiB, and a smaller one after it is not", async () => {
    const files = ["a.md", "b.md", "c.md", "d.md", "e.md"];
    const { left, names } = await completed(
      `for f in ${files.join(" ")}; do head -c 2000000 /dev/zero > $f; done; ${REPORT}`,
      [...files, "report.html"].map((path) => ({ path })),
    );
    expect(names).toEqual(["a.md", "b.md", "c.md", "d.md", "report.html"]);
    expect(left).toMatchObject([
      { path: "e.md", reason: expect.stringContaining("at most 8 MiB") },
    ]);
  });
});
