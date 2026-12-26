// @module-tag protection
/**
 * Who caused an event (docs/events.md, "Who caused an event"): the `actor` each way in records,
 * the name a person has, that it stands beside the older `by` without changing it, and the readers
 * that show it. The poll's is in `poll-triggers.test.ts`, the stop request's in `stop.test.ts`, and
 * a log without the field in `actor-old-log.test.ts`.
 */
import { writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  InboxResponse,
  TaskResponse,
} from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import {
  connect,
  StartResult,
  TaskDetail,
  twoFactories,
} from "../mcp/helpers.js";
import { json as httpJson, PAGE_ROOT } from "../ui/helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
  type CliRun,
} from "./helpers.js";

const temp = useTemp();
const FACTORY = "actor-factory";
const Event = z.looseObject({ type: z.string(), payload: z.looseObject({}) });

/** Runs `ofs` in a person's shell in which only `env` gives a name. */
type Run = (args: string[], env?: NodeJS.ProcessEnv) => Promise<CliRun>;

/** A scratch home with one small factory, whose tasks wait at the gate `ship`. */
async function scratch(): Promise<{ home: string; run: Run }> {
  const home = temp("home");
  await registerFactory(
    writeFactory(temp("factory"), { name: FACTORY, repositories: [] }),
    { env: personEnv({ OFS_HOME: home }) },
  );
  const drivers = fakeDrivers();
  return {
    home,
    run: (args, env = {}) =>
      cli(args, {
        home,
        cwd: home,
        driverFactory: drivers.factory,
        env: { OFS_ACTOR: undefined, ...env },
      }),
  };
}

const ok = async (run: Promise<CliRun>): Promise<string> => {
  const done = await run;
  expect(done.code, done.err).toBe(0);
  return done.out;
};

const start = (run: Run, env?: NodeJS.ProcessEnv): Promise<string> =>
  ok(run(["run", "make a change", "--factory", FACTORY], env));

/** The payloads of the task's events of one type, as `ofs log --json` prints them. */
async function payloads(run: Run, taskId: string, type: string) {
  const log = await ok(run(["log", taskId, "--json"]));
  return log
    .trim()
    .split("\n")
    .map((line) => parseJson(Event, line))
    .filter((e) => e.type === type)
    .map((e) => e.payload);
}

const person = (name: string) => ({ kind: "person", name, via: "cli" });

describe("the actor of a command", () => {
  it("is the person at the terminal, under the operating system's user name", async () => {
    const { run } = await scratch();
    const id = taskIdFrom(await start(run));
    const me = person(userInfo().username);
    expect(await payloads(run, id, "task.created")).toMatchObject([
      { actor: me },
    ]);
    expect(await payloads(run, id, "runner.started")).toMatchObject([
      { actor: me },
    ]);
  });

  it("has the name OFS_ACTOR gives, before the machine config's actor.name", async () => {
    const { home, run } = await scratch();
    updateConfig(personEnv({ OFS_HOME: home }), (config) => {
      config.actor = { name: "sam" };
    });
    const id = taskIdFrom(await start(run));
    await ok(run(["cancel", id], { OFS_ACTOR: "alex" }));
    expect(await payloads(run, id, "task.created")).toMatchObject([
      { actor: person("sam") },
    ]);
    expect(await payloads(run, id, "task.cancelled")).toMatchObject([
      { by: "human", channel: "cli", actor: person("alex") },
    ]);
  });

  it.each([
    ["is empty", "", "must not be empty"],
    ["is only spaces", "  ", "must not be empty"],
    [
      "holds a control character",
      "alex\nroot",
      "must be one line of plain text, without control characters",
    ],
  ])(
    "ignores an OFS_ACTOR that %s, with one warning line, and uses the next name",
    async (_, value, problem) => {
      const { home, run } = await scratch();
      updateConfig(personEnv({ OFS_HOME: home }), (config) => {
        config.actor = { name: "sam" };
      });
      const started = await run(
        ["run", "make a change", "--factory", FACTORY],
        { OFS_ACTOR: value },
      );
      expect(started.code).toBe(0);
      expect(started.err).toBe(
        `warning: OFS_ACTOR is ignored: it ${problem}\n`,
      );
      expect(
        await payloads(run, taskIdFrom(started.out), "task.created"),
      ).toMatchObject([{ actor: person("sam") }]);
    },
  );

  it("is an agent when the shell carries a coding agent's marker", async () => {
    const { run } = await scratch();
    const id = taskIdFrom(await start(run, { CLAUDECODE: "1" }));
    const actor = { kind: "agent", name: "agent", via: "cli" };
    const [created] = await payloads(run, id, "task.created");
    expect(created?.["actor"]).toEqual(actor);

    // The runtime's own marker: an agent it runs for a task.
    const env = { CLAUDECODE: "1", OFS_AGENT_SESSION: "1" };
    const other = taskIdFrom(await start(run, env));
    const [followUp] = await payloads(run, other, "task.created");
    expect(followUp?.["actor"]).toEqual({ ...actor, ofTask: true });
  });

  it("is the person, marked as the task's, for a command the runtime runs for a task", async () => {
    const { run } = await scratch();
    const env = { OFS_ACTOR: "alex", OFS_TASK_ID: "t-other" };
    const id = taskIdFrom(await start(run, env));
    const [created] = await payloads(run, id, "task.created");
    const actor = { ...person("alex"), ofTask: true };
    expect(created?.["actor"]).toEqual(actor);
    // A person's command too.
    await ok(run(["cancel", id], env));
    const [cancelled] = await payloads(run, id, "task.cancelled");
    expect(cancelled?.["actor"]).toEqual(actor);
  });

  it("is on the events of resume, resolve, a gate's note and its answer", async () => {
    const { run } = await scratch();
    const env = { OFS_ACTOR: "alex" };
    const alex = { actor: person("alex") };
    const started = await start(run, env);
    const [id, gate] = [taskIdFrom(started), gateIdFrom(started)];
    await ok(run(["gate", "note", gate, "--text", "reading"], env));
    await ok(run(["gate", "note", gate, "--clear"], env));
    await run(["answer", gate, "maybe", "--no-run"], env);
    await ok(run(["answer", gate, "approve", "--no-run"], env));
    await ok(run(["resume", id], env));
    for (const type of [
      "gate.noted",
      "gate.note_cleared",
      "gate.answer_rejected",
      "gate.answered",
    ])
      expect(await payloads(run, id, type), type).toMatchObject([
        { by: "human", ...alex },
      ]);
    expect(await payloads(run, id, "runner.started")).toMatchObject([
      alex,
      alex,
    ]);

    const other = taskIdFrom(await start(run, env));
    await ok(run(["cancel", other], env));
    await ok(run(["resolve", other, "--note", "by hand"], env));
    expect(await payloads(run, other, "task.resolved")).toMatchObject([
      { by: "human", ...alex },
    ]);
  });
});

describe("the actor of ofs retry", () => {
  it("is on task.retried, beside by", async () => {
    const home = temp("home");
    await registerFactory(
      writeFactory(temp("factory"), { name: FACTORY, repositories: [] }),
      { env: personEnv({ OFS_HOME: home }) },
    );
    // The turn never writes change.txt, so the stage's check fails the task.
    const drivers = fakeDrivers([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ summary: "nothing written" }),
      },
    ]);
    const run: Run = (args, env = {}) =>
      cli(args, { home, driverFactory: drivers.factory, env });
    const env = { OFS_ACTOR: "alex" };
    const failed = await run(["run", "work", "--factory", FACTORY], env);
    const id = taskIdFrom(failed.out);
    await ok(run(["retry", id, "--no-run"], env));
    expect(await payloads(run, id, "task.retried")).toMatchObject([
      { by: "human", channel: "cli", actor: person("alex") },
    ]);
  });
});

describe("the actor of a delegate", () => {
  it("is the delegate, and by and delegate stay as they were", async () => {
    const { home, run } = await scratch();
    updateConfig(personEnv({ OFS_HOME: home }), (config) => {
      config.delegates = {
        "foreman-bot": { gates: [{ factory: FACTORY, gate: "ship" }] },
      };
    });
    const started = await start(run);
    const gate = gateIdFrom(started);
    await ok(
      run(["answer", gate, "approve", "--as", "foreman-bot", "--no-run"]),
    );
    expect(
      await payloads(run, taskIdFrom(started), "gate.answered"),
    ).toMatchObject([
      {
        by: "delegate",
        delegate: "foreman-bot",
        channel: "cli",
        actor: { kind: "delegate", name: "foreman-bot", via: "cli" },
      },
    ]);
  });
});

describe("the actor of an MCP tool call", () => {
  it("is the agent whose session called start_task, and get_task returns it", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({
      home: f.home,
      spawnPid: process.pid,
      env: { CLAUDECODE: "1", OFS_ACTOR: "alex" },
    });
    try {
      const { task } = StartResult.parse(
        (
          await mcp.call("start_task", {
            name: "Fix the bug",
            request: "Build the field",
            cwd: f.webRepo,
          })
        ).json,
      );
      const agent = { kind: "agent", name: "agent", via: "mcp" };
      const [created] = mcp.runtime
        .store(f.web)
        .eventsOf(task.taskId, ["task.created"]);
      expect(created?.payload).toMatchObject({ actor: agent });
      const detail = TaskDetail.parse(
        (await mcp.call("get_task", { task: task.taskId })).json,
      );
      expect(detail["createdBy"]).toEqual(agent);
    } finally {
      await mcp.close();
    }
  });
});

describe("the readers of an actor", () => {
  it("ofs log, ofs show, their --json and the control room's API name it", async () => {
    const { home, run } = await scratch();
    const env = { OFS_ACTOR: "alex" };
    writeFileSync(join(home, "spec.md"), "# Spec\n");
    const started = await ok(
      run(["run", "work", "--factory", FACTORY, "--attach", "spec.md"], env),
    );
    const id = taskIdFrom(started);
    await ok(run(["answer", gateIdFrom(started), "approve"], env));

    const log = await ok(run(["log", id]));
    expect(log).toMatch(/task created.* \[alex \(person\) via cli\]\n/);
    expect(log).toMatch(
      /answered by human via cli.* \[alex \(person\) via cli\]\n/,
    );
    // What a run prints is the deterministic trace, which names nobody.
    expect(started).not.toContain("alex");
    const shown = await ok(run(["show", id]));
    expect(shown).toContain("  created by: alex (person) via cli\n");

    const actor = person("alex");
    const view = {
      createdBy: actor,
      documents: [{ name: "spec.md", actor }],
    };
    expect(
      parseJson(z.looseObject({}), await ok(run(["show", id, "--json"]))),
    ).toMatchObject({ ...view, gates: [{ gate: "ship", actor }] });

    const read = new ReadHome({ env: personEnv({ OFS_HOME: home }) });
    const server = await startAppServer({
      home: read,
      port: 0,
      webRoot: PAGE_ROOT,
    });
    try {
      const { task } = await httpJson<TaskResponse>(
        server.port,
        `/api/task/${id}`,
      );
      expect(task).toMatchObject(view);
      const inbox = await httpJson<InboxResponse>(server.port, "/api/inbox");
      expect(inbox.answered).toMatchObject([{ gate: "ship", actor }]);
    } finally {
      await server.close();
      read.close();
    }
  });
});
