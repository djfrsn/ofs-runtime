/**
 * `examples/command-factory` end to end with the scripted agent: the command stage runs no agent
 * turn, its outputs come from the outputs file and never from standard output, and the edge
 * after it is taken from that output with no foreman turn in the log.
 */
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { ReadHome } from "../../src/runtime/read.js";
import { WorkPool } from "../../src/runtime/work-pool.js";
import { readWorkPool } from "../../src/runtime/work-status.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { json } from "../ui/helpers.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  makeRepo,
  taskIdFrom,
  useTemp,
  saysOf,
} from "./helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/command-factory", import.meta.url),
);

/** The scripted agent: a small change, then a report. The command stage gets no rule. */
function rules(lines: number): FakeRule[] {
  const body = Array.from({ length: lines }, (_, i) => `  line ${i + 1};\n`);
  return [
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done(
        { summary: "added a greeting" },
        { files: { "greet.js": `function greet() {\n${body.join("")}}\n` } },
      ),
    },
    {
      kind: "stage",
      stage: "review",
      reply: reply.done({ verdict: "approved", findings: [] }),
    },
    { kind: "stage", stage: "report", reply: reply.done({ report: "done" }) },
  ];
}

async function setup(lines: number) {
  const home = temp("home");
  const factory = join(temp("factory"), "command-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example/demo-app.git",
  );
  writeFileSync(join(repo, "greet.js"), "function greet() {}\n");
  gitIn(repo, "add", ".");
  gitIn(repo, "commit", "-q", "-m", "greet");
  const drivers = fakeDrivers(rules(lines));
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${repo}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  return {
    home,
    factory,
    opts: { home, driverFactory: drivers.factory, cwd: repo },
    calls: drivers.calls,
  };
}

/** Reads something from the factory's state store and closes it again. */
function store<T>(home: string, factory: string, read: (store: Store) => T): T {
  const opened = Store.open(
    { name: "command-factory", root: factory },
    { env: { OFS_HOME: home } },
  );
  try {
    return read(opened);
  } finally {
    opened.close();
  }
}

/** The events of one task of the factory. */
function logOf(home: string, factory: string, taskId: string): OfsEvent[] {
  return store(home, factory, (s) => readTaskLog(s, taskId));
}

describe("a command stage under the machine's work pool", () => {
  it("leaves a measured run, and waits for nothing when it declares weight 0", async () => {
    const pooled = await setup(2);
    const run = await cli(["run", "Add a greeting."], pooled.opts);
    expect(run.out).toContain("completed");
    const history =
      readWorkPool({ OFS_HOME: pooled.home }, { history: true }).history ?? [];
    expect(
      history.map((k) => [k.kind, k.key.replace(/^\S+ /, "")]),
    ).toContainEqual(["command", "stage measure"]);

    // With the whole pool held by something else, a command of weight 0 still runs.
    const free = await setup(2);
    const file = join(free.factory, "factory.yaml");
    const text = readFileSync(file, "utf8");
    expect(text).toContain("          shell: sh\n");
    writeFileSync(
      file,
      text.replace(
        "          shell: sh\n",
        "          shell: sh\n          weight: 0\n",
      ),
    );
    const pool = WorkPool.open({ OFS_HOME: free.home });
    const whole = await pool.enter({
      kind: "exec",
      label: "the suite",
      key: "suite",
      weight: "all",
    });
    try {
      const second = await cli(["run", "Add a greeting."], free.opts);
      expect(second.out + second.err).toContain("completed");
    } finally {
      whole.done();
      pool.close();
    }
  });
});

describe("examples/command-factory", () => {
  it("validates", async () => {
    const r = await cli(["validate", EXAMPLE], { home: temp("home") });
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
  });

  it("runs the command stage without an agent turn and routes on its output", async () => {
    const { home, factory, opts, calls } = await setup(2);
    const run = await cli(["run", "Add a greeting."], opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));

    const events = logOf(home, factory, taskId);
    const ofMeasure = events.filter((e) => e.stage === "measure");
    // No agent turn for the command stage, and no session opened for it.
    expect(ofMeasure.map((e) => e.type)).not.toContain("turn.started");
    expect(ofMeasure.map((e) => e.type)).not.toContain("turn.completed");
    expect(ofMeasure.map((e) => e.type)).not.toContain("session.started");
    expect(calls().some((t) => t.meta.stage === "measure")).toBe(false);

    // The outputs are the file's: what the command printed went to the log and nowhere else.
    const printed = ofMeasure.find((e) => e.type === "command.ended");
    expect(
      printed?.type === "command.ended"
        ? store(home, factory, (s) => s.readText(printed.payload.output))
        : "",
    ).toContain("measuring: added a greeting");
    const accepted = ofMeasure.find((e) => e.type === "output.accepted");
    // The one line of the fixture's greet.js was replaced by four: 1 removed + 4 added.
    expect(
      accepted?.type === "output.accepted" ? accepted.payload.outputs : null,
    ).toEqual({ size: "small", lines: 5 });
    const ended = ofMeasure.find((e) => e.type === "command.ended");
    expect(ended?.type === "command.ended" && ended.payload.result).toBe(
      "success",
    );

    // The report the command wrote is attached by its stage, and the task's record lists it.
    const attached = ofMeasure.filter((e) => e.type === "document.attached");
    expect(attached.map((e) => e.payload)).toMatchObject([
      {
        name: "change-size.md",
        title: "Size of the change",
        by: { kind: "stage", stage: "measure", visit: 1 },
      },
    ]);
    const shown = await cli(["show", taskId], { home });
    expect(shown.out).toContain("by stage measure visit 1): Size of the");
    expect(shown.out).not.toContain("documents not attached");
    const written = await cli(["document", taskId, "change-size.md"], { home });
    expect(written.out).toContain("5 lines: small.");

    // The edge was taken by output, and no foreman turn chose it.
    const edge = events.find(
      (e) => e.type === "edge.chosen" && e.payload.from === "measure",
    );
    expect(edge?.type === "edge.chosen" && edge.payload.how).toBe("output");
    expect(edge?.type === "edge.chosen" && edge.payload.to).toBe("report");
    expect(edge?.type === "edge.chosen" && edge.payload.condition).toEqual({
      output: "size",
      of: "measure",
      value: "small",
    });
    expect(
      events.some(
        (e) => e.type === "turn.completed" && e.payload.kind === "edge",
      ),
    ).toBe(false);
    // The review stage is the other arm of the condition, and it did not run.
    expect(
      events.filter((e) => e.type === "stage.started").map((e) => e.stage),
    ).toEqual(["implement", "measure", "report"]);
  });

  // `cmd` is never on PATH on a POSIX machine; on Windows it is, and the factory would run.
  it.skipIf(process.platform === "win32")(
    "is refused before a task starts when its shell is not on this machine",
    async () => {
      const { home, factory } = await setup(2);
      const text = readFileSync(join(factory, "factory.yaml"), "utf8");
      writeFileSync(
        join(factory, "factory.yaml"),
        text.replace("shell: sh", "shell: cmd"),
      );
      const doctor = await cli(["doctor"], { home });
      expect(doctor.out).toContain("commands/shell-missing");
      expect(doctor.out).toContain("measure");
      expect(doctor.code).not.toBe(0);
    },
  );

  it("goes on without a document the command did not write, and `ofs show` and the page say so", async () => {
    const { home, factory, opts } = await setup(2);
    const file = join(factory, "factory.yaml");
    const text = readFileSync(file, "utf8");
    writeFileSync(
      file,
      text.replace(
        "- path: change-size.md",
        "- path: change-size.md\n          - path: chart.html",
      ),
    );
    const run = await cli(["run", "Add a greeting."], opts);
    const taskId = taskIdFrom(run.out);
    expect(run.out).toMatch(saysOf(taskId, "completed"));
    const shown = await cli(["show", taskId], { home });
    expect(shown.out).toContain(
      "documents not attached:\n    chart.html (stage measure visit 1): no such file was there when the command ended\n",
    );
    const read = new ReadHome({ env: { ...process.env, OFS_HOME: home } });
    const server = await startAppServer({
      home: read,
      port: 0,
      webRoot: EXAMPLE,
    });
    try {
      const { task } = await json<TaskResponse>(
        server.port,
        `/api/task/${taskId}`,
      );
      expect(task.documents.map((d) => [d.name, d.by])).toEqual([
        ["change-size.md", { kind: "stage", stage: "measure", visit: 1 }],
      ]);
      expect(task.documentsLeftOut).toEqual([
        {
          stage: "measure",
          visit: 1,
          path: "chart.html",
          reason: "no such file was there when the command ended",
        },
      ]);
    } finally {
      await server.close();
      read.close();
    }
  });
});

describe("examples/command-factory with a large change", () => {
  it("takes the other edge when the command measures a large change", async () => {
    const { home, factory, opts } = await setup(40);
    const run = await cli(["run", "Add a lot."], opts);
    expect(run.err).toBe("");
    const taskId = taskIdFrom(run.out);
    const events = logOf(home, factory, taskId);
    expect(
      events.filter((e) => e.type === "stage.started").map((e) => e.stage),
    ).toEqual(["implement", "measure", "review", "report"]);
    const edge = events.find(
      (e) => e.type === "edge.chosen" && e.payload.from === "measure",
    );
    expect(edge?.type === "edge.chosen" && edge.payload.condition?.value).toBe(
      "large",
    );
  });
});
