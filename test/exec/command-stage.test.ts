/**
 * A stage whose work is a command the runtime runs (`x-ofs.run`, docs/execution.md): no agent
 * turn and no session, outputs taken from the outputs file, every other end a failed task, and
 * the crash rule. Deterministic: the commands are `sh` one-liners in a scratch `OFS_HOME`.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { RUN_SHELLS } from "../../src/exec/config.js";
import { Executor } from "../../src/exec/executor.js";
import { shellFound } from "../../src/exec/shells.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { retryTask } from "../../src/exec/interventions.js";
import { Store } from "../../src/exec/store.js";
import { SimulatedCrash } from "../../src/exec/errors.js";
import { AGENT_SESSION_MARKER } from "../../src/harness/env.js";
import type { OfsEvent } from "../../src/exec/events.js";
import type {
  EffectiveFactory,
  Json,
  JsonObject,
} from "../../src/model/types.js";
import { drive, makeFactory, useTempHome, type StageSpec } from "./helpers.js";

const ctx = useTempHome();

/** A name this test puts into the runtime's own environment; removed after each test. */
const OWN = "OFS_TEST_COMMAND_SECRET";

/** A shell of the list that this machine does not have, when there is one. */
const ABSENT = RUN_SHELLS.find((shell) => !shellFound(shell));

afterEach(() => {
  delete process.env[OWN];
  delete process.env[AGENT_SESSION_MARKER];
});

/**
 * `report` (an agent stage) and `measure` (a command stage), then end. The command's `x-ofs.run`
 * is the test's.
 */
function factory(home: string, spec: JsonObject, extra: JsonObject = {}) {
  const measure: StageSpec = {
    worker: "foreman",
    prompt: "The command counts the files it was asked about.",
    outputs: "What the command wrote to its outputs file.",
    x: { run: spec, ...extra },
    to: "end",
  };
  return makeFactory({
    name: "commands",
    root: `${home}/checkouts/commands`,
    workers: { foreman: { role: "foreman" } },
    blueprint: {
      worker: "foreman",
      start: "report",
      stages: {
        report: {
          worker: "foreman",
          prompt: "Say what to measure.",
          to: "measure",
        },
        measure,
      },
    },
  });
}

interface Run {
  status: string;
  failureReason: string | undefined;
  events: OfsEvent[];
  store: Store;
  taskId: string;
  executor: Executor;
  effective: EffectiveFactory;
}

/** The one agent stage of the factory: it says what the command then measures. */
const REPORT = [
  {
    kind: "stage" as const,
    stage: "report",
    reply: reply.done({ what: "the files" }),
  },
];

function newExecutor(effective: EffectiveFactory, store: Store): Executor {
  return new Executor({
    factory: effective,
    store,
    driver: new FakeAgent(scriptTable(REPORT), { sessions: store.sessions }),
  });
}

async function run(x: JsonObject, extra: JsonObject = {}): Promise<Run> {
  const effective = factory(ctx.home, x, extra);
  const store = Store.open(effective);
  const executor = newExecutor(effective, store);
  const task = executor.createTask("Measure the change.");
  const { outcome } = await drive(executor, task.id, []);
  return {
    status: outcome.status,
    failureReason: outcome.failureReason,
    events: store.events(task.id),
    store,
    taskId: task.id,
    executor,
    effective,
  };
}

/** The outputs the stage ended with, from its `output.accepted` event. */
function accepted(events: readonly OfsEvent[]): Json | undefined {
  const event = events.find(
    (e) => e.type === "output.accepted" && e.stage === "measure",
  );
  return event?.type === "output.accepted" ? event.payload.outputs : undefined;
}

/** Writes `text` to the outputs file the runtime passes the command. */
const write = (text: string): string =>
  `printf %s ${JSON.stringify(text)} > "$OFS_OUTPUTS_FILE"`;

describe("a command stage", () => {
  it("runs the command instead of an agent turn, and takes its outputs from the file", async () => {
    const result = await run({
      shell: "sh",
      command: `echo '{"ignored": true}'; ${write('{"files": 3}')}`,
    });
    expect(result.failureReason).toBeUndefined();
    expect(result.status).toBe("completed");
    expect(accepted(result.events)).toEqual({ files: 3 });
    // No turn, no session and no cost for the stage: the agent stage before it has both.
    const ofMeasure = result.events.filter((e) => e.stage === "measure");
    expect(ofMeasure.map((e) => e.type)).not.toContain("turn.completed");
    expect(ofMeasure.map((e) => e.type)).not.toContain("session.started");
    const started = ofMeasure.find((e) => e.type === "stage.started");
    expect(
      started?.type === "stage.started" ? started.payload.session : "set",
    ).toBeUndefined();
    const ended = ofMeasure.find((e) => e.type === "command.ended");
    expect(ended?.type === "command.ended" && ended.payload.result).toBe(
      "success",
    );
    // Standard output goes to the log as a blob, and is never read as outputs.
    const out =
      ended?.type === "command.ended"
        ? result.store.readText(ended.payload.output)
        : "";
    expect(out).toContain('{"ignored": true}');
    result.store.close();
  });

  it("takes an exit code the stage maps to success", async () => {
    const result = await run({
      shell: "sh",
      command: `${write('{"files": 1}')}; exit 3`,
      exitCodes: { 3: "success" },
    });
    expect(result.failureReason).toBeUndefined();
    expect(accepted(result.events)).toEqual({ files: 1 });
    result.store.close();
  });

  it("fails the task on a code the stage maps to fail", async () => {
    const result = await run({
      shell: "sh",
      command: "exit 2",
      exitCodes: { 0: "success", 2: "fail" },
    });
    expect(result.status).toBe("failed");
    expect(result.failureReason).toContain("exit code 2");
    expect(result.failureReason).toContain("maps to fail");
    expect(result.failureReason).toContain("blobs/");
    result.store.close();
  });

  it("fails the task on a code the stage does not list", async () => {
    const result = await run({ shell: "sh", command: "exit 7" });
    expect(result.status).toBe("failed");
    expect(result.failureReason).toContain("does not list");
    const ended = result.events.find((e) => e.type === "command.ended");
    expect(ended?.type === "command.ended" && ended.payload.result).toBe(
      "unlisted",
    );
    result.store.close();
  });

  it("stops the command at its timeout and fails the task", async () => {
    const result = await run({
      shell: "sh",
      command: "sleep 30",
      timeoutSeconds: 1,
    });
    expect(result.status).toBe("failed");
    expect(result.failureReason).toContain("killed after 1s");
    // No code came back, and the reason says so rather than leaving it out.
    expect(result.failureReason).toContain("exit code none");
    expect(result.failureReason).toContain("blobs/");
    result.store.close();
  });

  // The runtime refuses a factory whose shell this machine lacks before a task starts
  // (`checkRunShells`); this is what the executor itself does when one is missing anyway.
  it.skipIf(ABSENT === undefined)(
    "fails the task when the shell is not on this machine",
    async () => {
      const result = await run({ shell: ABSENT ?? "sh", command: "true" });
      expect(result.status).toBe("failed");
      expect(result.failureReason).toContain("could not be run with");
      expect(result.failureReason).toContain("exit code none");
      expect(result.failureReason).toContain("blobs/");
      const ended = result.events.find((e) => e.type === "command.ended");
      expect(ended?.type === "command.ended" && ended.payload.result).toBe(
        "not-started",
      );
      result.store.close();
    },
  );
});

describe("the outputs file of a command stage", () => {
  it("is {} when the command writes nothing", async () => {
    const result = await run({ shell: "sh", command: "echo nothing" });
    expect(accepted(result.events)).toEqual({});
    result.store.close();
  });

  it("is {} when the command removes it", async () => {
    const result = await run({
      shell: "sh",
      command: 'rm -f "$OFS_OUTPUTS_FILE"',
    });
    expect(result.failureReason).toBeUndefined();
    expect(accepted(result.events)).toEqual({});
    result.store.close();
  });

  it("fails the task when it is not JSON", async () => {
    const result = await run({ shell: "sh", command: write("not json") });
    expect(result.failureReason).toContain("is not JSON");
    result.store.close();
  });

  it("fails the task when the command put a folder in its place", async () => {
    const result = await run({
      shell: "sh",
      command: 'rm -f "$OFS_OUTPUTS_FILE" && mkdir "$OFS_OUTPUTS_FILE"',
    });
    expect(result.status).toBe("failed");
    expect(result.failureReason).toContain("not a regular file");
    const ended = result.events.find((e) => e.type === "command.ended");
    expect(ended?.type === "command.ended" && ended.payload.result).toBe(
      "bad-outputs",
    );
    result.store.close();
  });

  // chmod cannot take read access away on Windows.
  it.skipIf(process.platform === "win32")(
    "fails the task when it cannot be read (POSIX only: Windows ignores chmod's read bits)",
    async () => {
      const result = await run({
        shell: "sh",
        command: `${write('{"files": 1}')} && chmod 000 "$OFS_OUTPUTS_FILE"`,
      });
      // Running as root, a mode of 000 still reads: then the outputs are simply accepted.
      if (process.getuid?.() === 0) {
        expect(result.failureReason).toBeUndefined();
      } else {
        expect(result.status).toBe("failed");
        expect(result.failureReason).toContain("cannot be read");
      }
      result.store.close();
    },
  );

  it("fails the task when it is JSON but not an object", async () => {
    const result = await run({ shell: "sh", command: write("[1, 2]") });
    expect(result.failureReason).toContain("not an object");
    result.store.close();
  });

  it("fails the task when it is over a mebibyte", async () => {
    const result = await run({
      shell: "sh",
      command:
        'printf \'{"big": "\' > "$OFS_OUTPUTS_FILE"; ' +
        'head -c 1100000 /dev/zero | tr "\\0" "x" >> "$OFS_OUTPUTS_FILE"; ' +
        'printf \'"}\' >> "$OFS_OUTPUTS_FILE"',
    });
    expect(result.failureReason).toContain("over the limit");
    result.store.close();
  });

  it("fails the task when it does not match the stage's output schema", async () => {
    const result = await run(
      { shell: "sh", command: write('{"files": "three"}') },
      {
        outputSchema: {
          type: "object",
          required: ["files"],
          properties: { files: { type: "integer" } },
        },
      },
    );
    expect(result.failureReason).toContain("output schema");
    // As for every other end: which it was, the exit code, and where the output is.
    expect(result.failureReason).toContain("exit code 0");
    expect(result.failureReason).toContain("blobs/");
    result.store.close();
  });
});

describe("the environment of a command stage", () => {
  it("holds what the runtime sets and nothing of the runtime's own", async () => {
    process.env[OWN] = "a-credential";
    const result = await run({
      shell: "sh",
      command: `printf '{"task": "%s", "stage": "%s", "outputs": "%s", "secret": "%s"}' "$OFS_TASK_ID" "$OFS_STAGE" "$(basename "$OFS_OUTPUTS_FILE")" "${"$" + OWN}" > "$OFS_OUTPUTS_FILE"`,
    });
    expect(accepted(result.events)).toEqual({
      task: result.taskId,
      stage: "measure",
      // The command reads `OFS_OUTPUTS_FILE` and writes the file it names.
      outputs: "measure-1.json",
      // A variable outside the cleaned environment is not there at all.
      secret: "",
    });
    result.store.close();
  });

  // `ofs validate` refuses an env entry that names one of these (`x-ofs/run-reserved-env-name`);
  // a graph built in code still cannot move the outputs file or clear the session marker.
  it("keeps the names the runtime owns whatever the stage's env says", async () => {
    // This test needs the marker, so it sets it itself (see CONTRIBUTING.md).
    process.env[AGENT_SESSION_MARKER] = "1";
    const result = await run({
      shell: "sh",
      command: `printf '{"task": "%s", "outputs": "%s", "marker": "%s"}' "$OFS_TASK_ID" "$(basename "$OFS_OUTPUTS_FILE")" "${"$" + AGENT_SESSION_MARKER}" > "$OFS_OUTPUTS_FILE"`,
      env: {
        OFS_TASK_ID: "t-forged",
        OFS_OUTPUTS_FILE: "/dev/null",
        [AGENT_SESSION_MARKER]: "",
      },
    });
    expect(result.failureReason).toBeUndefined();
    expect(accepted(result.events)).toEqual({
      task: result.taskId,
      outputs: "measure-1.json",
      // The marker the runtime carries reaches the command; the stage could not clear it.
      marker: "1",
    });
    result.store.close();
  });

  it("resolves a reference to an earlier stage's output", async () => {
    const result = await run({
      shell: "sh",
      command: `printf '{"seen": "%s", "task": "%s"}' "$WHAT" "$TASK" > "$OFS_OUTPUTS_FILE"`,
      env: { WHAT: "{{outputs.report.what}}", TASK: "{{task.id}}" },
    });
    expect(accepted(result.events)).toEqual({
      seen: "the files",
      task: result.taskId,
    });
    result.store.close();
  });

  it("fails the stage when a reference names a key the stage did not write", async () => {
    const result = await run({
      shell: "sh",
      command: "true",
      env: { WHAT: "{{outputs.report.missing}}" },
    });
    expect(result.status).toBe("failed");
    expect(result.failureReason).toContain("no output missing");
    // The command never ran: nothing was started.
    expect(result.events.some((e) => e.type === "command.started")).toBe(false);
    result.store.close();
  });
});

describe("a crash while the command ran", () => {
  it("fails the task on resume, and `ofs retry` runs the command again", async () => {
    const effective = factory(ctx.home, {
      shell: "sh",
      command: write('{"files": 2}'),
    });
    // The dead runner's lease has to expire before another runner takes the task over.
    let offset = 0;
    const store = Store.open(effective, { now: () => Date.now() + offset });
    const first = newExecutor(effective, store);
    const task = first.createTask("Measure it.");
    // Killed at the step that enters the command stage, so the task stands where a crash
    // during the command leaves it.
    const crashing = new Executor({
      factory: effective,
      store,
      driver: new FakeAgent(scriptTable(REPORT), { sessions: store.sessions }),
      onStep: () => {
        if (store.getPosition(task.id).phase.kind === "command")
          throw new SimulatedCrash("killed while the command ran");
      },
    });
    await expect(crashing.run(task.id)).rejects.toThrow(SimulatedCrash);
    // What the dying process had already written: the start of the command, with no end.
    store.append(
      task.id,
      [
        {
          type: "command.started",
          payload: {
            visit: 1,
            shell: "sh",
            command: "measure",
            outputsFile: `commands/${task.id}/measure-1.json`,
          },
        },
      ],
      { runId: `${task.id}/root`, stage: "measure" },
    );
    offset += 10 * 60_000;

    const resumed = await newExecutor(effective, store).run(task.id);
    expect(resumed.status).toBe("failed");
    expect(resumed.failureReason).toContain("ofs retry");
    expect(resumed.failureReason).toContain("may have had effects");
    // It did not run the command again by itself.
    expect(
      store.events(task.id).filter((e) => e.type === "command.ended"),
    ).toEqual([]);

    retryTask(store, task.id, { by: "person", channel: "cli" });
    offset += 10 * 60_000;
    const after = await newExecutor(effective, store).run(task.id);
    expect(after.failureReason).toBeUndefined();
    expect(after.status).toBe("completed");
    expect(accepted(store.events(task.id))).toEqual({ files: 2 });
    store.close();
  });
});

describe("bash", () => {
  const hasBash = (() => {
    try {
      execFileSync("bash", ["-c", "exit 0"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  })();

  it.skipIf(!hasBash)("runs a command written for bash", async () => {
    const result = await run({
      shell: "bash",
      command: `printf '{"shell": "%s"}' "${"${BASH_VERSION:+bash}"}" > "$OFS_OUTPUTS_FILE"`,
    });
    expect(result.failureReason).toBeUndefined();
    expect(accepted(result.events)).toEqual({ shell: "bash" });
    result.store.close();
  });
});

describe("the outputs file itself", () => {
  it("is made outside the task's worktrees, one per visit", async () => {
    const result = await run({ shell: "sh", command: write('{"ok": true}') });
    const started = result.events.find((e) => e.type === "command.started");
    const relative =
      started?.type === "command.started"
        ? started.payload.outputsFile
        : "none";
    expect(relative).toMatch(/^commands\/t-[a-z0-9]+\/measure-1\.json$/);
    // The file is under the factory, not in the task's workspace.
    expect(relative).not.toContain("workspaces");
    const path = join(result.store.paths.dir, relative);
    expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ ok: true });
    result.store.close();
  });
});
