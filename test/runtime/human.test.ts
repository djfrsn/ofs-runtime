// @module-tag protection
/**
 * Eval (d): the human-only functions refuse to run inside an agent session.
 * Eval (f): the capability check refuses a factory with hooks before any turn runs.
 * Also: the API module cannot reach the human-only functions; cancel and retry.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { configPath } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { listOpenGates, startTask } from "../../src/runtime/api.js";
import {
  agentMarker,
  answerGate,
  cancelTask,
  CODING_AGENT_MARKERS,
  HumanOnlyError,
  retryTask,
} from "../../src/runtime/human.js";
import {
  FactoryNotRunnableError,
  openRuntime,
} from "../../src/runtime/runtime.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  sampleRules,
  taskIdFrom,
  gateIdFrom,
  useTemp,
  writeFactory,
  parseJson,
  present,
  saysOf,
} from "./helpers.js";
import { reply } from "../../src/exec/fake-agent.js";

const temp = useTemp();

async function factoryWithGate(prefix: string) {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  await registerFactory(
    writeFactory(temp(prefix), { name: `${prefix}-factory`, repositories: [] }),
    { env },
  );
  return { home, env };
}

describe("eval (d): human-only functions", () => {
  it("refuse under OFS_AGENT_SESSION, in the API and through the CLI", async () => {
    const { home, env } = await factoryWithGate("guard");
    const drivers = fakeDrivers();
    const rt = openRuntime({ env, driverFactory: drivers.factory });
    let gateId: string;
    let taskId: string;
    try {
      const started = await startTask(rt, {
        request: "make a change",
        factory: "guard-factory",
      });
      expect(started.outcome?.status).toBe("waiting_gate");
      gateId = present(started.outcome?.openGates[0]?.id, "the open gate");
      taskId = started.task.id;
    } finally {
      await rt.close();
    }

    const agentRt = openRuntime({
      env: { ...env, OFS_AGENT_SESSION: "1" },
      driverFactory: drivers.factory,
    });
    try {
      expect(() => answerGate(agentRt, gateId, { choice: "approve" })).toThrow(
        HumanOnlyError,
      );
      expect(() => answerGate(agentRt, gateId, { choice: "approve" })).toThrow(
        /inside an agent session \(OFS_AGENT_SESSION is set\)/,
      );
      // `cancelTask` runs the factory's `x-ofs.finally` steps, so it is async: the refusal
      // comes back as a rejection, before anything of the task is touched.
      await expect(cancelTask(agentRt, taskId)).rejects.toThrow(HumanOnlyError);
      expect(() => retryTask(agentRt, taskId)).toThrow(HumanOnlyError);
      // Reading still works, and the gate is still open.
      expect(listOpenGates(agentRt).map((g) => g.id)).toEqual([gateId]);
    } finally {
      await agentRt.close();
    }

    const viaCli = await cli(["answer", gateId, "approve"], {
      home,
      env: { OFS_AGENT_SESSION: "1" },
      driverFactory: drivers.factory,
    });
    expect(viaCli.code).toBe(2);
    expect(viaCli.err).toContain("refusing to answer a gate");
    const cancelled = await cli(["cancel", taskId], {
      home,
      env: { OFS_AGENT_SESSION: "1" },
    });
    expect(cancelled.code).toBe(2);
    const inbox = await cli(["inbox", "--json"], { home });
    expect(
      parseJson(z.array(z.looseObject({ id: z.string() })), inbox.out).map(
        (g) => g.id,
      ),
    ).toEqual([gateId]);

    // The refusal also holds when the variable is set in this process, not only in the runtime's env.
    process.env["OFS_AGENT_SESSION"] = "1";
    const plain = openRuntime({ env });
    try {
      expect(() => answerGate(plain, gateId, { choice: "approve" })).toThrow(
        HumanOnlyError,
      );
    } finally {
      delete process.env["OFS_AGENT_SESSION"];
      await plain.close();
    }
  });

  it("refuse inside a coding agent, and from a terminal that is not interactive unless allowed", async () => {
    const { home } = await factoryWithGate("marker");
    const drivers = fakeDrivers(
      sampleRules([
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done({ summary: "nothing" }),
        },
      ]),
    );
    const opts = { home, driverFactory: drivers.factory };
    // A failed task (for retry) and a task at its gate (for answer and cancel).
    const failed = taskIdFrom(
      (await cli(["run", "fails", "--factory", "marker-factory"], opts)).out,
    );
    const gated = await cli(["run", "gate", "--factory", "marker-factory"], {
      home,
      driverFactory: fakeDrivers().factory,
    });
    const gateId = gateIdFrom(gated.out);
    const gatedTask = taskIdFrom(gated.out);

    for (const marker of CODING_AGENT_MARKERS) {
      const name = marker.endsWith("*")
        ? `${marker.slice(0, -1)}MODEL`
        : marker;
      const env = { [name]: "1" };
      for (const args of [
        ["answer", gateId, "approve"],
        ["cancel", gatedTask],
        ["retry", failed],
      ]) {
        const refused = await cli(args, { ...opts, env });
        expect(refused.code, `${name} ${args[0]}`).toBe(2);
        expect(refused.err).toContain(
          `this command runs inside a coding agent (${name} is set)`,
        );
        expect(refused.err).toContain("run the command in your own terminal");
      }
    }
    expect(CODING_AGENT_MARKERS).toEqual(
      expect.arrayContaining([
        "CLAUDECODE",
        "CLAUDE_CODE_ENTRYPOINT",
        "CODEX_SANDBOX",
        "CODEX_THREAD_ID",
        "OPENCODE",
        "CURSOR_AGENT",
        "GEMINI_CLI",
        "AIDER_*",
      ]),
    );
    expect(agentMarker({ AIDER_X: "" })).toBeUndefined();
    expect(agentMarker({ PATH: "/bin" })).toBeUndefined();

    // Not an interactive terminal: refused, unless OFS_HUMAN_NON_INTERACTIVE=1.
    for (const args of [
      ["answer", gateId, "approve", "--no-run"],
      ["cancel", gatedTask],
      ["retry", failed, "--no-run"],
    ]) {
      const refused = await cli(args, { ...opts, interactive: false });
      expect(refused.code).toBe(2);
      expect(refused.err).toContain(
        "standard input is not an interactive terminal (in a script of your own, set OFS_HUMAN_NON_INTERACTIVE=1)",
      );
    }
    const scripted = await cli(["answer", gateId, "approve", "--no-run"], {
      ...opts,
      interactive: false,
      env: { OFS_HUMAN_NON_INTERACTIVE: "1" },
    });
    expect(scripted.code).toBe(0);
    const retried = await cli(["retry", failed, "--no-run"], opts);
    expect(retried.code).toBe(0);
    const cancelled = await cli(["cancel", failed], {
      ...opts,
      interactive: false,
      env: { OFS_HUMAN_NON_INTERACTIVE: "1" },
    });
    expect(cancelled.code).toBe(0);

    // The log records how each arrived.
    const payloads = async (id: string, type: string) =>
      (await cli(["log", id, "--json"], { home })).out
        .trim()
        .split("\n")
        .map((l) =>
          parseJson(
            z.looseObject({ type: z.string(), payload: z.looseObject({}) }),
            l,
          ),
        )
        .filter((e) => e.type === type)
        .map((e) => e.payload);
    expect(await payloads(gatedTask, "gate.answered")).toMatchObject([
      { channel: "cli", by: "human", interactive: false },
    ]);
    expect(await payloads(failed, "task.retried")).toMatchObject([
      { channel: "cli", interactive: true },
    ]);
    expect(await payloads(failed, "task.cancelled")).toMatchObject([
      { channel: "cli", interactive: false },
    ]);
  });

  it("api.ts does not import human.ts, exec/gates.ts or exec/interventions.ts (directly or not)", () => {
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../src");
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(
        /^\s*(?:import|export)[^'"]*from\s+['"](\.[^'"]+)['"]/gm,
      )) {
        const spec = present(m[1], "the import's path").replace(/\.js$/, ".ts");
        visit(join(dirname(file), spec));
      }
    };
    visit(join(root, "runtime/api.ts"));
    const reached = [...seen]
      .map((f) => f.slice(root.length + 1).replaceAll("\\", "/"))
      .toSorted();
    expect(reached).toContain("runtime/run.ts");
    expect(reached).not.toContain("runtime/human.ts");
    // Answering as a delegate of a person is the CLI's too (`ofs answer --as`, 331).
    expect(reached).not.toContain("runtime/delegate.ts");
    expect(reached).not.toContain("exec/gates.ts");
    expect(reached).not.toContain("exec/interventions.ts");
    expect(reached).not.toContain("exec/factory-accept.ts");
    // Marking a failed task as finished by hand is a person's too (`ofs resolve`, 335);
    // only the module that reads a resolution back is on this side of the line.
    expect(reached).not.toContain("runtime/resolve.ts");
    expect(reached).not.toContain("exec/resolve-task.ts");
    expect(reached).toContain("exec/resolution.ts");
    expect(reached).not.toContain("exec/index.ts");
  });

  it("cancel and retry work for a person", async () => {
    const { home } = await factoryWithGate("ops");
    // `implement` fails its check every time: no change file.
    const failing = fakeDrivers(
      sampleRules([
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done({ summary: "nothing" }),
        },
      ]),
    );
    const run = await cli(["run", "will fail", "--factory", "ops-factory"], {
      home,
      driverFactory: failing.factory,
    });
    expect(run.code).toBe(1);
    expect(run.out).toMatch(/task (t-[a-z0-9]+) "will fail" failed: /);
    const taskId = present(
      /task (t-[a-z0-9]+) "will fail" failed/.exec(run.out)?.[1],
      "the failed task's id",
    );
    expect(run.out).toContain(`retry with: ofs retry ${taskId}`);

    // Retry with a fixed agent: the task continues from the failed step and reaches the gate.
    const fixed = fakeDrivers();
    const retried = await cli(["retry", taskId], {
      home,
      driverFactory: fixed.factory,
    });
    expect(retried.code).toBe(0);
    expect(retried.out).toMatch(saysOf(taskId, "waits at a gate"));

    const cancelled = await cli(["cancel", taskId, "--reason", "not needed"], {
      home,
    });
    expect(cancelled.code).toBe(0);
    expect(cancelled.out).toContain(
      `task ${taskId} in ops-factory is cancelled`,
    );
    expect((await cli(["inbox"], { home })).out).toBe("no open gates\n");
    // A gate of a cancelled task is not offered anywhere.
    const resumed = await cli(["resume", taskId], {
      home,
      driverFactory: fixed.factory,
    });
    expect(resumed.code).toBe(1);
    expect(resumed.out).toBe(`task ${taskId} is cancelled\n`);
    expect(
      JSON.parse((await cli(["list", "--json"], { home })).out)[0].openGates,
    ).toBe(0);
    const shown = await cli(["show", taskId], { home });
    expect(shown.out).not.toContain("ofs answer");
    expect(
      JSON.parse((await cli(["show", taskId, "--json"], { home })).out)
        .openGates,
    ).toEqual([]);
    expect((await cli(["cancel", taskId], { home })).code).toBe(2);
    expect((await cli(["show", "t-zzzzzz"], { home })).code).toBe(2);
    expect((await cli(["show", "nonsense"], { home })).err).toContain(
      "is not a task id",
    );
  });
});

/** The removed key by which a machine config silenced the refusal of hooks (docs/removed.md). */
const CLAIMS_HOOKS =
  "adapters: { claude-code: { capabilities: { hooks: [claude-code] } } }\n";

describe("eval (f): capability check", () => {
  it("says that hooks are not run where the machine config claims them, and runs work without hooks", async () => {
    const { home, env } = await factoryWithGate("claims");
    const file = configPath(env);
    writeFileSync(file, `${readFileSync(file, "utf8")}${CLAIMS_HOOKS}`);
    const said = `warning: ${file}: adapters.claude-code.capabilities.hooks does nothing now: hooks are not run; remove it\n`;
    const drivers = fakeDrivers();
    const doctor = await cli(["doctor", "--offline"], { home });
    expect(doctor.err).toContain(said);
    const run = await cli(["run", "anything", "--factory", "claims-factory"], {
      home,
      driverFactory: drivers.factory,
    });
    expect(run.err).toContain(said);
    expect(run.err).not.toContain("cannot run on this machine");
    taskIdFrom(run.out);
    expect(drivers.calls().length).toBeGreaterThan(0);
  });

  it("refuses a factory with hooks before any turn runs, whatever the machine config claims", async () => {
    const home = temp("home");
    const env = { ...process.env, OFS_HOME: home };
    writeFileSync(configPath(env), CLAIMS_HOOKS);
    const dir = writeFactory(temp("hooked"), {
      name: "hooked-factory",
      repositories: [],
      implementerExtra:
        "hooks:\n  - format: claude-code\n    path: /opt/hooks/pre-tool\n",
    });
    // Valid OFS: registration succeeds.
    await registerFactory(dir, { env });
    const drivers = fakeDrivers();
    const run = await cli(["run", "anything", "--factory", "hooked-factory"], {
      home,
      driverFactory: drivers.factory,
    });
    expect(run.code).toBe(2);
    expect(run.err).toContain("cannot run on this machine");
    expect(run.err).toContain(
      "workers/implementer/worker.md:/hooks error harness/hooks-unsupported",
    );
    expect(drivers.calls()).toEqual([]);
    expect(drivers.agents).toEqual([]);
    // No task was created.
    expect(
      (await cli(["tasks", "--factory", "hooked-factory"], { home })).out,
    ).toBe("no tasks in hooked-factory\n");

    const rt = openRuntime({ env, driverFactory: drivers.factory });
    try {
      await expect(
        startTask(rt, { request: "x", factory: "hooked-factory" }),
      ).rejects.toBeInstanceOf(FactoryNotRunnableError);
    } finally {
      await rt.close();
    }
  });
});
