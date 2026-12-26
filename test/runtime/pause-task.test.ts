// @module-tag data
/**
 * `ofs pause`, `ofs stop <task>` and `ofs resume` of one task, given from another process while
 * `ofs start` works on it (docs/execution.md, "A paused task"). Each command runs on a runtime of
 * its own on the same home, which is what another process is. The agent is scripted; the turn of a
 * task that asks for "held work" is held until the test lets it go or the runner aborts it. `ofs
 * start --drain` returns once nothing is runnable, so a drain that ends has shown that nothing more
 * starts for a paused task. Each drain is a runner of its own.
 */
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { TASK_ACT_PATH } from "../../src/app/act.js";
import type { OfsEvent } from "../../src/exec/events.js";
import {
  FakeAgent,
  scriptTable,
  type FakeReply,
} from "../../src/exec/fake-agent.js";
import { AGENT_SESSION_MARKER } from "../../src/harness/env.js";
import type { TurnRequest } from "../../src/model/types.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime, type DriverFactory } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import { refusal, room } from "../app/act-helpers.js";
import { alive } from "../harness/helpers.js";
import { gone, hangingScript, pidWritten } from "../helpers/pid-file.js";
import {
  cli,
  personEnv,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();
const Shown = z.object({ task: z.object({ cuts: z.unknown() }) });

/** Something a test waits for: `open` resolves `opened`. */
function latch() {
  const at = new AbortController();
  return { open: () => at.abort(), opened: once(at.signal, "abort") };
}

type Home = Awaited<ReturnType<typeof homeWith>>;

/** A home with the sample factory, one run slot, and `edit` made to its factory.yaml. */
async function homeWith(edit: (yaml: string) => string = (yaml) => yaml) {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const dir = writeFactory(temp("factory"), {
    name: "pause-factory",
    repositories: [],
  });
  const file = join(dir, "factory.yaml");
  writeFileSync(file, edit(readFileSync(file, "utf8")));
  await registerFactory(dir, { env });
  updateConfig(env, (c) => {
    c.limits.parallelRuns = 1;
  });
  return { home, env, dir };
}

const ofs = (set: Home, args: string[], env: NodeJS.ProcessEnv = {}) =>
  cli(args, { home: set.home, cwd: set.dir, env });

/** The command, which must succeed; what it said. */
async function done(set: Home, ...args: string[]): Promise<string> {
  const run = await ofs(set, args);
  expect(run.code, run.out + run.err).toBe(0);
  return run.out;
}

const queue = async (set: Home, request: string) =>
  taskIdFrom(await done(set, "run", request, "--detach"));

async function eventsOf(set: Home, task: string): Promise<OfsEvent[]> {
  const runtime = openRuntime({ env: set.env });
  try {
    const entry = present(runtime.factories()[0], "the factory");
    return runtime.store(entry).events(task);
  } finally {
    await runtime.close();
  }
}

const count = (events: readonly OfsEvent[], type: OfsEvent["type"]) =>
  events.filter((e) => e.type === type).length;

const isReport = (e: OfsEvent) =>
  e.type === "stage.started" && e.stage === "report";

/** The agent, whose implement turn of a "held work" task waits for `go`, or ends with its signal. */
function heldAgent() {
  const inTurn = latch();
  const go = latch();
  const table = scriptTable(sampleRules());
  const script = async (turn: TurnRequest): Promise<FakeReply> => {
    if (turn.meta.stage === "implement" && turn.prompt.includes("held work")) {
      const cut = new Promise<never>((_, reject) => {
        turn.signal?.addEventListener("abort", () =>
          reject(new Error("the turn was aborted")),
        );
      });
      inTurn.open();
      await Promise.race([go.opened, cut]);
    }
    return table(turn);
  };
  const factory: DriverFactory = (ctx) =>
    new FakeAgent(script, { sessions: ctx.sessions, reportSessions: true });
  return { factory, inTurn: inTurn.opened, go: go.open };
}

/** Runs `ofs start --drain` to its end, with `during` beside it; returns the lines it printed. */
async function drain(
  set: Home,
  driverFactory: DriverFactory,
  during: () => Promise<void> = async () => undefined,
): Promise<string[]> {
  const runtime = openRuntime({ env: set.env, driverFactory, pollMs: 10 });
  const lines: string[] = [];
  try {
    const loop = runStartLoop(runtime, {
      drain: true,
      log: (line) => lines.push(line),
    });
    await Promise.all([during(), loop]);
    expect((await loop).errors, lines.join("\n")).toBe(0);
    return lines;
  } finally {
    await runtime.close();
  }
}

/** `ofs resume`, which goes on with the task in its own process: no runner is alive. */
async function resume(
  set: Home,
  { factory: driverFactory }: Pick<ReturnType<typeof heldAgent>, "factory">,
  task: string,
  note: string,
  code = 0,
): Promise<string> {
  const run = await cli(["resume", task, "--note", note], {
    home: set.home,
    cwd: set.dir,
    driverFactory,
  });
  expect(run.code, run.out + run.err).toBe(code);
  return run.out;
}

/** The task's log and its stored state agree. */
const verified = (set: Home, task: string) => done(set, "verify", task);

describe("a pause while an agent's turn runs", () => {
  it("lets the turn end and keeps it, starts nothing after it, frees the slot, and a resume goes on with the next step", async () => {
    const set = await homeWith();
    const agent = heldAgent();
    const task = await queue(set, "held work");
    const other = await queue(set, "other work");
    const lines = await drain(set, agent.factory, async () => {
      await agent.inTurn;
      const said = await done(set, "pause", task, "--note", "look first");
      expect(said).toContain("is pausing since");
      expect(said).toContain(
        "the agent's turn of stage implement runs to its end first",
      );
      expect(await done(set, "tasks")).toContain("running (pausing)");
      expect(await done(set, "pause", task)).toContain("was paused already");
      agent.go();
    });
    const events = await eventsOf(set, task);
    expect(count(events, "turn.completed")).toBe(1);
    expect(count(events, "work.stopped")).toBe(0);
    // The turn's step is the last one: its check, the next step, did not run.
    expect(
      events.findLast((e) => e.type === "step.committed")?.payload,
    ).toEqual(expect.objectContaining({ step: "turn" }));
    expect(count(events, "check.ran")).toBe(0);
    expect(count(events, "task.paused")).toBe(1);
    // The one slot went to the task that waited for it.
    expect(lines).toContain(`running pause-factory ${other} (queued)`);
    expect(count(await eventsOf(set, other), "gate.opened")).toBe(1);
    const shown = await done(set, "show", task);
    expect(shown).toMatch(/held: paused since \S+, by .*"look first"/);
    expect(await done(set, "tasks")).toContain("running (paused)");
    await verified(set, task);

    // Another runner: the pause outlives the one it was given to.
    await drain(set, agent.factory);
    expect(await eventsOf(set, task)).toHaveLength(events.length);

    await resume(set, agent, task, "go on");
    const after = await eventsOf(set, task);
    // The next step, and the turn is not asked again.
    expect(count(after, "turn.started")).toBe(1);
    expect(count(after, "check.ran")).toBe(1);
    expect(count(after, "gate.opened")).toBe(1);
    expect(after.find((e) => e.type === "task.resumed")?.payload).toMatchObject(
      {
        by: "human",
        channel: "cli",
        note: "go on",
      },
    );
    expect(await done(set, "show", task)).not.toContain("held:");
    await verified(set, task);
  });
});

describe("a stop of one task", () => {
  it("cuts the turn, keeps none of it, and a resume asks it again in the same conversation", async () => {
    const set = await homeWith();
    const agent = heldAgent();
    const task = await queue(set, "held work");
    const other = await queue(set, "other work");
    // The turn is never let go: the drain can only end because the stop cut it.
    const lines = await drain(set, agent.factory, async () => {
      await agent.inTurn;
      await done(set, "stop", task, "--note", "wrong way");
    });
    const events = await eventsOf(set, task);
    expect(count(events, "turn.completed")).toBe(0);
    expect(count(events, "error")).toBe(0);
    expect(events.find((e) => e.type === "task.paused")?.payload).toMatchObject(
      {
        how: "stop",
        running: { step: "turn", stage: "implement" },
        note: "wrong way",
        by: "human",
      },
    );
    expect(
      events.find((e) => e.type === "work.stopped")?.payload,
    ).toMatchObject({ during: "turn", reason: "stopped" });
    // The runner itself went on.
    expect(lines).toContain(`running pause-factory ${other} (queued)`);
    expect(await done(set, "show", task)).toContain("held: paused since");
    await verified(set, task);

    agent.go();
    await resume(set, agent, task, "again");
    const after = await eventsOf(set, task);
    expect(count(after, "turn.started")).toBe(2);
    expect(count(after, "turn.completed")).toBe(1);
    expect(count(after, "stage.started")).toBe(1);
    const opened = after.flatMap((e) =>
      e.type === "session.configured" ? [e.payload] : [],
    );
    expect(opened.slice(-2).map((o) => o.action)).toEqual(["new", "load"]);
    expect(opened.at(-1)?.sessionId).toBe(opened.at(-2)?.sessionId);
    await verified(set, task);
  });

  it("cuts a turn that a pause let run", async () => {
    const set = await homeWith();
    const agent = heldAgent();
    const task = await queue(set, "held work");
    await drain(set, agent.factory, async () => {
      await agent.inTurn;
      await done(set, "pause", task);
      await done(set, "stop", task);
    });
    const events = await eventsOf(set, task);
    expect(
      events.flatMap((e) => (e.type === "task.paused" ? [e.payload.how] : [])),
    ).toEqual(["pause", "stop"]);
    expect(count(events, "turn.completed")).toBe(0);
    await verified(set, task);
  });

  it("kills a check, which runs again after a resume", async () => {
    const gate = join(temp("check-gate"), "hang");
    writeFileSync(gate, "yes");
    const { command, pidFile } = hangingScript(
      temp("check"),
      `readFileSync(${JSON.stringify(gate)}, "utf8") === "yes"`,
    );
    const set = await homeWith((yaml) =>
      yaml.replace(
        "run: test -f change.txt",
        () => `run: ${JSON.stringify(command)}`,
      ),
    );
    const agent = heldAgent();
    const task = await queue(set, "a change");
    await drain(set, agent.factory, async () => {
      const pid = await pidWritten(pidFile);
      await done(set, "stop", task);
      expect(await gone(pid)).toBe(true);
    });
    const events = await eventsOf(set, task);
    expect(count(events, "check.ran")).toBe(0);
    expect(
      events.find((e) => e.type === "work.stopped")?.payload,
    ).toMatchObject({ during: "checks", reason: "stopped" });
    writeFileSync(gate, "no");
    await resume(set, agent, task, "again");
    const after = await eventsOf(set, task);
    expect(count(after, "check.ran")).toBe(1);
    expect(count(after, "turn.started")).toBe(1);
    expect(count(after, "gate.opened")).toBe(1);
    await verified(set, task);
  });
});

describe("a stop while the command of a stage runs", () => {
  /** A home whose task first runs a command that never ends, and that command. */
  async function commandHome(rerun: boolean) {
    const { command, pidFile } = hangingScript(temp("command"));
    const set = await homeWith((yaml) =>
      yaml.replace(
        "    to: implement\n  stages:\n",
        () =>
          `    to: measure\n  stages:\n    measure:\n      worker: foreman\n      prompt: Measure.\n      outputs: Nothing.\n      x-ofs:\n        run: { shell: sh, command: ${JSON.stringify(command)}, rerun: ${rerun} }\n      to: implement\n`,
      ),
    );
    return { set, pidFile };
  }

  it("says before it cuts a command stage that the command is not run again, and cuts it only when told to", async () => {
    const { set, pidFile } = await commandHome(false);
    const agent = heldAgent();
    const task = await queue(set, "a change");
    await drain(set, agent.factory, async () => {
      const pid = await pidWritten(pidFile);
      const told = await ofs(set, ["stop", task]);
      expect(told.code).toBe(2);
      expect(told.err).toContain("runs the command of stage measure");
      expect(told.err).toContain("is not run again by itself");
      expect(told.err).toContain("Nothing was stopped");
      expect(told.err).toContain(`ofs stop ${task} --cut-command`);
      // The page is told the same before its question, and its server holds it to the same rule.
      const r = await room(set.home);
      const { task: shown } = Shown.parse(
        JSON.parse((await r.get(`/api/task/${task}`)).body),
      );
      expect(shown.cuts).toEqual({
        step: "command",
        stage: "measure",
        commandLost: true,
      });
      const sent = await r.act(`${TASK_ACT_PATH}/stop`, { task });
      expect(sent.status).toBe(409);
      expect(refusal(sent).error).toContain("is not run again by itself");
      expect(alive(pid)).toBe(true);
      expect(count(await eventsOf(set, task), "task.paused")).toBe(0);
      await done(set, "stop", task, "--cut-command");
      expect(await gone(pid)).toBe(true);
    });
    await verified(set, task);
    // The rule of a command that was cut: the task fails with the reason, until ofs retry.
    const said = await resume(set, agent, task, "again", 1);
    expect(said).toContain("when the task was stopped");
    expect(said).toContain("ofs retry");
    expect(count(await eventsOf(set, task), "command.started")).toBe(1);
  });

  it("cuts at once a command that its factory lets run again", async () => {
    const { set, pidFile } = await commandHome(true);
    const task = await queue(set, "a change");
    await drain(set, heldAgent().factory, async () => {
      const pid = await pidWritten(pidFile);
      await done(set, "stop", task);
      expect(await gone(pid)).toBe(true);
    });
    expect(count(await eventsOf(set, task), "work.stopped")).toBe(1);
  });
});

describe("a pause while nothing of the task runs", () => {
  it("keeps a queued task from starting until it is resumed", async () => {
    const set = await homeWith();
    const agent = heldAgent();
    const task = await queue(set, "a change");
    const other = await queue(set, "other work");
    expect(await done(set, "pause", task)).toContain("is paused since");
    const lines = await drain(set, agent.factory);
    expect(lines).toContain(`running pause-factory ${other} (queued)`);
    expect(count(await eventsOf(set, task), "stage.started")).toBe(0);
    await verified(set, task);
    await resume(set, agent, task, "now");
    expect(count(await eventsOf(set, task), "gate.opened")).toBe(1);
  });

  it("leaves an open gate to be answered, and the step its answer releases waits", async () => {
    const set = await homeWith();
    const agent = heldAgent();
    const task = await queue(set, "a change");
    await drain(set, agent.factory);
    await done(set, "pause", task);
    const gate = present(
      (await eventsOf(set, task)).findLast((e) => e.type === "gate.opened"),
      "the gate",
    ).payload.gateId;
    const said = await done(set, "answer", gate, "approve");
    expect(said).toContain(`is paused; it goes on after: ofs resume ${task}`);
    await drain(set, agent.factory);
    expect((await eventsOf(set, task)).some(isReport)).toBe(false);
    await verified(set, task);
    await resume(set, agent, task, "now");
    const after = await eventsOf(set, task);
    expect(after.some(isReport)).toBe(true);
    expect(count(after, "task.completed")).toBe(1);
  });

  it("is ended by a cancel, and a retry then goes on unpaused", async () => {
    const set = await homeWith();
    const agent = heldAgent();
    const task = await queue(set, "a change");
    await done(set, "pause", task);
    await done(set, "cancel", task);
    await verified(set, task);
    await done(set, "retry", task, "--no-run");
    expect(await done(set, "show", task)).not.toContain("held:");
    await drain(set, agent.factory);
    expect(count(await eventsOf(set, task), "gate.opened")).toBe(1);
  });
});

describe("what is refused", () => {
  /** The command is refused with exit 2 and these words, and writes nothing. */
  async function refused(
    set: Home,
    args: string[],
    words: string,
    env: NodeJS.ProcessEnv = {},
  ) {
    const run = await ofs(set, args, env);
    expect([args, run.code]).toEqual([args, 2]);
    expect(run.err).toContain(words);
  }

  it("refuses to pause or stop a task that ended, to resume one that is not paused, and flags that do not go together", async () => {
    const set = await homeWith();
    const task = await queue(set, "a change");
    await refused(
      set,
      ["resume", task, "--note", "x"],
      `task ${task} is not paused (it is queued)`,
    );
    await refused(set, ["stop", task, "--now"], "--now goes with ofs stop");
    await refused(set, ["stop", "--note", "x"], "go with a task");
    await done(set, "cancel", task);
    for (const how of ["pause", "stop"])
      await refused(
        set,
        [how, task],
        `task ${task} is already cancelled, so there is nothing to ${how}`,
      );
    const events = await eventsOf(set, task);
    expect(count(events, "task.paused") + count(events, "task.resumed")).toBe(
      0,
    );
  });

  it("refuses an agent of a task every one of the three, also as a delegate", async () => {
    const set = await homeWith();
    const task = await queue(set, "a change");
    updateConfig(set.env, (c) => {
      c.delegates = {
        bot: {
          commands: [
            {
              factory: "pause-factory",
              commands: ["pause", "stop", "resume"],
            },
          ],
        },
      };
    });
    const agent = { [AGENT_SESSION_MARKER]: "1" };
    const inside = "runs inside an agent session";
    for (const as of [[], ["--as", "bot"]]) {
      await refused(set, ["pause", task, ...as], inside, agent);
      await refused(set, ["stop", task, ...as], inside, agent);
    }
    // The same delegate from outside a task's session may.
    await done(set, "pause", task, "--as", "bot", "--note", "for the night");
    for (const as of [[], ["--as", "bot"]])
      await refused(set, ["resume", task, ...as], inside, agent);
    const events = await eventsOf(set, task);
    expect(count(events, "task.resumed")).toBe(0);
    expect(events.find((e) => e.type === "task.paused")?.payload).toMatchObject(
      {
        by: "delegate",
        delegate: "bot",
        note: "for the night",
        rule: { factory: "pause-factory" },
      },
    );
    expect(await done(set, "show", task)).toContain("paused by bot");
  });
});
