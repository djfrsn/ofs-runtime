/**
 * The MCP server over a real MCP client connection (in memory): every tool, factory selection by
 * `cwd`, errors, the exact tool list, auto-start on and off, and a task started through MCP that
 * reaches a gate which only the human-only module can answer.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { continueTask } from "../../src/runtime/api.js";
import { answerGate } from "../../src/runtime/human.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { runStartLoop } from "../../src/runtime/start.js";
import {
  fakeDrivers,
  makeRepo,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import { connect, homeEnv } from "./helpers.js";
import { personEnv } from "../runtime/helpers.js";

const temp = useTemp();

const EXPECTED_TOOLS = [
  "get_task",
  "get_task_log",
  "list_factories",
  "list_gates",
  "list_tasks",
  "start_task",
];

/** Two factories, each driving one repository with a checkout that has a matching remote. */
async function twoFactories() {
  const home = temp("home");
  const env = homeEnv(home);
  const webDir = writeFactory(temp("web"), {
    name: "web-factory",
    repositories: [{ owner: "acme-test", name: "web" }],
  });
  const docsDir = writeFactory(temp("docs"), {
    name: "docs-factory",
    repositories: [{ owner: "acme-test", name: "docs" }],
  });
  const webRepo = makeRepo(
    join(temp("repo"), "web"),
    "git@github.com:acme-test/web.git",
  );
  const docsRepo = makeRepo(
    join(temp("repo"), "docs"),
    "https://github.com/acme-test/docs.git",
  );
  const web = (
    await registerFactory(webDir, {
      env,
      checkouts: { "acme-test/web": webRepo },
    })
  ).factory;
  const docs = (await registerFactory(docsDir, { env })).factory;
  return { home, env, web, docs, webDir, docsDir, webRepo, docsRepo };
}

interface StartResult {
  task: { taskId: string; status: string; factory: string };
  factory: { name: string; id: string };
  runtimeProcess: string;
  runtimePid?: number;
  next: string;
}

describe("ofs MCP server: tool list", () => {
  it("offers exactly the start and read tools, none that answers, cancels, retries, registers or configures", async () => {
    const mcp = await connect({ home: temp("home") });
    try {
      const { tools } = await mcp.client.listTools();
      // The plugin eval's mocks carry this list (`_tools.json`), so the model sees the real schemas there.
      const saved = JSON.parse(
        readFileSync(
          new URL("../../plugin/evals/mocks/ofs/_tools.json", import.meta.url),
          "utf8",
        ),
      ) as {
        tools: Array<{
          name: string;
          description?: string;
          inputSchema: unknown;
        }>;
      };
      expect(
        saved.tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      ).toEqual(
        tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
        })),
      );
      expect(tools.map((t) => t.name).sort()).toEqual(EXPECTED_TOOLS);
      for (const tool of tools) {
        expect(tool.name).not.toMatch(
          /answer|approve|reject|cancel|retry|resume|register|checkout|config|delete|remove|write|set/i,
        );
        const description = tool.description ?? "";
        expect(description.length).toBeGreaterThan(40);
        // No description offers to cancel or retry; "answer" appears only as what the human does.
        expect(description).not.toMatch(
          /cancel|retry|retries|unregister|config\.yaml/i,
        );
        for (const m of description.matchAll(/answer/gi)) {
          const around = description.slice(
            Math.max(0, (m.index ?? 0) - 80),
            (m.index ?? 0) + 80,
          );
          expect(around, tool.name).toMatch(/human/i);
        }
        // No input carries an answer, a choice or a config value.
        const props = Object.keys(
          (tool.inputSchema as { properties?: Record<string, unknown> })
            .properties ?? {},
        );
        for (const p of props)
          expect(p).not.toMatch(/answer|choice|gate|approve|config|autoStart/i);
        if (tool.name !== "start_task")
          expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      }
      const startProps = Object.keys(
        (
          tools.find((t) => t.name === "start_task")?.inputSchema as {
            properties: Record<string, unknown>;
          }
        ).properties,
      ).sort();
      expect(startProps).toEqual(["cwd", "factory", "request", "stage"]);
      expect(tools.find((t) => t.name === "list_gates")?.description).toContain(
        "must not run that command yourself",
      );
    } finally {
      await mcp.close();
    }
  });
});

describe("ofs MCP server: empty OFS_HOME", () => {
  it("returns empty lists with a hint to register, and start_task explains instead of failing obscurely", async () => {
    const home = temp("home");
    const mcp = await connect({ home });
    try {
      const factories = await mcp.call("list_factories");
      expect(factories.isError).toBe(false);
      expect(factories.json).toMatchObject({ factories: [] });
      expect((factories.json as { hint: string }).hint).toContain(
        "ofs register",
      );
      expect((await mcp.call("list_tasks")).json).toMatchObject({ tasks: [] });
      expect((await mcp.call("list_gates")).json).toMatchObject({
        openGates: [],
      });
      const started = await mcp.call("start_task", {
        request: "do something",
        cwd: temp("anywhere"),
      });
      expect(started.isError).toBe(true);
      expect(started.text).toContain("No factory is registered");
      expect(started.text).toContain("ofs register");
      expect(mcp.spawns).toEqual([]);
      const unknown = await mcp.call("get_task", { task: "t-zzzzzz" });
      expect(unknown).toMatchObject({
        isError: true,
        text: "no task t-zzzzzz in any registered factory",
      });
      // Nothing was written to the config.
      expect(readConfig(homeEnv(home)).factories).toEqual([]);
    } finally {
      await mcp.close();
    }
  });
});

describe("ofs MCP server: choosing the factory", () => {
  it("chooses by cwd (git remote, mapped checkout, factory folder) or by name, and reports errors with candidates", async () => {
    const f = await twoFactories();
    const mcp = await connect({
      home: f.home,
      cwd: temp("elsewhere"),
      spawnPid: process.pid,
    });
    try {
      const listed = (await mcp.call("list_factories")).json as {
        factories: Array<{
          name: string;
          repositories: Array<{ repository: string; checkout: string | null }>;
          tasks: Record<string, number>;
          openGates: number;
        }>;
      };
      const byName = Object.fromEntries(
        listed.factories.map((x) => [x.name, x]),
      );
      expect(byName["web-factory"]?.repositories).toEqual([
        { repository: "acme-test/web", checkout: f.webRepo },
      ]);
      expect(byName["docs-factory"]?.repositories).toEqual([
        { repository: "acme-test/docs", checkout: null },
      ]);
      expect(byName["web-factory"]).toMatchObject({
        tasks: { running: 0, queued: 0, waitingGate: 0 },
        openGates: 0,
      });

      // By the git remote of the checkout at cwd (docs has no mapped checkout; its remote decides).
      const viaRemote = (
        await mcp.call("start_task", {
          request: "fix the docs typo",
          cwd: join(f.docsRepo),
        })
      ).json as StartResult;
      expect(viaRemote.factory.name).toBe("docs-factory");
      expect(viaRemote.task).toMatchObject({
        status: "queued",
        factory: "docs-factory",
        request: "fix the docs typo",
      });
      expect(viaRemote.task.taskId).toMatch(/^t-[a-z0-9]+$/);

      // By the checkout of web (and from a subfolder).
      const viaCheckout = (
        await mcp.call("start_task", {
          request: "fix the web bug",
          cwd: f.webRepo,
        })
      ).json as StartResult;
      expect(viaCheckout.factory.name).toBe("web-factory");
      // Inside the factory folder.
      const viaFolder = (
        await mcp.call("start_task", {
          request: "from the factory folder",
          cwd: join(f.webDir, "workers"),
        })
      ).json as StartResult;
      expect(viaFolder.factory.name).toBe("web-factory");
      // By name, with an entry stage.
      const byFactory = (
        await mcp.call("start_task", {
          request: "report only",
          factory: "docs-factory",
          stage: "report",
        })
      ).json as StartResult;
      expect(byFactory.factory.name).toBe("docs-factory");
      expect(
        (await mcp.call("get_task", { task: byFactory.task.taskId })).json,
      ).toMatchObject({ entryStage: "report", status: "queued" });

      // Errors: a directory that is neither a factory nor a checkout, an unknown name, an unknown stage.
      const nowhere = await mcp.call("start_task", {
        request: "x",
        cwd: temp("plain"),
      });
      expect(nowhere.isError).toBe(true);
      expect(nowhere.text).toContain(
        "neither inside a registered factory nor in a git checkout",
      );
      expect(nowhere.text).toContain("web-factory");
      expect(nowhere.text).toContain("docs-factory");
      const noMatch = await mcp.call("start_task", {
        request: "x",
        cwd: makeRepo(
          join(temp("repo"), "other"),
          "git@github.com:acme-test/other.git",
        ),
      });
      expect(noMatch.isError).toBe(true);
      expect(noMatch.text).toContain("no registered factory drives");
      const unknown = await mcp.call("start_task", {
        request: "x",
        factory: "nope-factory",
      });
      expect(unknown.isError).toBe(true);
      expect(unknown.text).toContain(
        'no registered factory matches "nope-factory"',
      );
      expect(unknown.text).toContain("docs-factory");
      const badStage = await mcp.call("start_task", {
        request: "x",
        factory: "web-factory",
        stage: "nope",
      });
      expect(badStage).toMatchObject({ isError: true });
      expect(badStage.text).toContain(
        "nope is not a stage of web-factory; stages: implement, report",
      );

      // Listing and filtering.
      const all = (await mcp.call("list_tasks")).json as {
        tasks: Array<{ taskId: string; factory: string; status: string }>;
      };
      // Newest first (tasks created in the same millisecond may tie, so compare as sets here).
      expect(all.tasks.map((t) => t.taskId).sort()).toEqual(
        [byFactory, viaFolder, viaCheckout, viaRemote]
          .map((s) => s.task.taskId)
          .sort(),
      );
      expect(all.tasks[all.tasks.length - 1]?.taskId).not.toBe(
        byFactory.task.taskId,
      );
      const docsOnly = (
        await mcp.call("list_tasks", {
          factory: "docs-factory",
          status: "queued",
        })
      ).json as { tasks: unknown[] };
      expect(docsOnly.tasks).toHaveLength(2);
      expect(
        (
          (await mcp.call("list_tasks", { status: "completed" })).json as {
            tasks: unknown[];
          }
        ).tasks,
      ).toEqual([]);
      const badStatus = await mcp.call("list_tasks", { status: "done" });
      expect(badStatus.isError).toBe(true);
      expect(
        (await mcp.call("list_tasks", { factory: "nope" })).text,
      ).toContain('no registered factory matches "nope"');
      const counts = (await mcp.call("list_factories")).json as {
        factories: Array<{ name: string; tasks: { queued: number } }>;
      };
      expect(
        counts.factories.find((x) => x.name === "web-factory")?.tasks.queued,
      ).toBe(2);
    } finally {
      await mcp.close();
    }
  });

  it("returns the diagnostics of an invalid factory", async () => {
    const f = await twoFactories();
    writeFileSync(
      join(f.docsDir, "factory.yaml"),
      'schemaVersion: "0.2.0"\nname: docs-factory\nblueprint: 3\n',
    );
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const result = await mcp.call("start_task", {
        request: "x",
        factory: "docs-factory",
      });
      expect(result.isError).toBe(true);
      expect(result.text).toContain(
        `factory docs-factory (${f.docs.id}) is not valid`,
      );
      expect(result.text).toMatch(/diagnostics:\n {2}factory\.yaml/);
      expect(mcp.logs).toEqual([]);
      // The other factory is still listed; the broken one too, with its problem or repositories.
      const listed = (await mcp.call("list_factories")).json as {
        factories: Array<{ name: string }>;
      };
      expect(listed.factories.map((x) => x.name).sort()).toEqual([
        "docs-factory",
        "web-factory",
      ]);
    } finally {
      await mcp.close();
    }
  });
});

describe("ofs MCP server: auto-start", () => {
  it("starts one detached `ofs start --drain` when none runs, and only once for quick calls", async () => {
    const f = await twoFactories();
    const mcp = await connect({
      home: f.home,
      spawnPid: process.pid,
      env: { CLAUDECODE: "1", CLAUDE_CODE_SESSION_ID: "parent-session" },
    });
    try {
      const first = (
        await mcp.call("start_task", { request: "one", factory: "web-factory" })
      ).json as StartResult;
      expect(first.runtimeProcess).toBe("started");
      expect(first.runtimePid).toBe(process.pid);
      expect(first.next).toContain("started in the background");
      expect(mcp.spawns).toHaveLength(1);
      const spawn = mcp.spawns[0];
      expect(spawn?.command).toBe(process.execPath);
      expect(spawn?.args).toEqual(["fake-cli-entry.js", "start", "--drain"]);
      expect(spawn?.env["OFS_HOME"]).toBe(f.home);
      expect(spawn?.cwd).toBe(f.home);
      // The parent coding agent's session markers are not passed on.
      expect(mcp.runtime.env["CLAUDECODE"]).toBe("1");
      expect(spawn?.env["CLAUDECODE"]).toBeUndefined();
      expect(spawn?.env["CLAUDE_CODE_SESSION_ID"]).toBeUndefined();
      // The spawned pid is alive (here: this process), so a second call does not start another.
      const second = (
        await mcp.call("start_task", { request: "two", factory: "web-factory" })
      ).json as StartResult;
      expect(second.runtimeProcess).toBe("started");
      expect(mcp.spawns).toHaveLength(1);
    } finally {
      await mcp.close();
    }
  });

  it("reports an already running runtime process and starts nothing", async () => {
    const f = await twoFactories();
    const holder = openRuntime({ env: f.env });
    const lock = holder.machine.acquireRuntimeLock();
    expect(lock.held).toBeDefined();
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const result = (
        await mcp.call("start_task", { request: "one", factory: "web-factory" })
      ).json as StartResult;
      expect(result.runtimeProcess).toBe("already_running");
      expect(result.next).toContain("is running and will pick the task up");
      expect(mcp.spawns).toEqual([]);
    } finally {
      await mcp.close();
      lock.held?.release();
      await holder.close();
    }
  });

  it("with mcp.autoStart false: queues, starts nothing, and tells the user to run ofs start; the setting survives a register", async () => {
    const f = await twoFactories();
    updateConfig(f.env, (c) => {
      c.mcp.autoStart = false;
    });
    await registerFactory(f.webDir, { env: f.env });
    expect(readConfig(f.env).mcp.autoStart).toBe(false);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const result = (
        await mcp.call("start_task", { request: "one", factory: "web-factory" })
      ).json as StartResult;
      expect(result.runtimeProcess).toBe("not_running");
      expect(result.next).toContain("`ofs start`");
      expect(result.task.status).toBe("queued");
      expect(mcp.spawns).toEqual([]);
    } finally {
      await mcp.close();
    }
  });
});

describe("ofs MCP server: a task started through MCP reaches a gate only the human answers", () => {
  it("reads the gate, cannot answer it through any tool, and continues after answerGate (human.ts)", async () => {
    const f = await twoFactories();
    const drivers = fakeDrivers();
    const mcp = await connect({
      home: f.home,
      driverFactory: drivers.factory,
      spawnPid: process.pid,
    });
    try {
      const started = (
        await mcp.call("start_task", {
          request: "make the change",
          cwd: f.webRepo,
        })
      ).json as StartResult;
      const taskId = started.task.taskId;
      expect(drivers.calls()).toEqual([]);

      // What the detached `ofs start --drain` would do, in process with the fake agent.
      const runner = openRuntime({
        env: f.env,
        driverFactory: drivers.factory,
        pollMs: 20,
      });
      try {
        const drained = await runStartLoop(runner, { drain: true });
        expect(drained.runs).toBe(1);
      } finally {
        await runner.close();
      }

      const task = (await mcp.call("get_task", { task: taskId })).json as {
        status: string;
        meaning: string;
        position: { stage?: string };
        openGate: {
          gateId: string;
          question: string;
          presented: string;
          allowedAnswers: string[];
          humanRunsOneOf: string[];
          note: string;
        } | null;
        outputs: Record<string, { outputs: unknown }>;
      };
      expect(task.status).toBe("waiting_gate");
      expect(task.meaning).toContain("waits for the human");
      expect(task.outputs["implement"]?.outputs).toEqual({
        summary: "wrote change.txt",
      });
      const gate = task.openGate;
      if (!gate) throw new Error("no open gate");
      expect(gate.question).toBe("Ship the change?");
      expect(gate.presented).toContain("wrote change.txt");
      expect(gate.allowedAnswers).toEqual(["approve", "reject"]);
      expect(gate.humanRunsOneOf).toEqual([
        `ofs answer ${gate.gateId} approve`,
        `ofs answer ${gate.gateId} reject`,
      ]);
      expect(gate.note).toContain("Do not run it yourself");

      const gates = (await mcp.call("list_gates")).json as {
        openGates: Array<{
          gateId: string;
          factory: string;
          taskId: string;
          stage: string;
          gate: string;
          ageSeconds: number;
        }>;
        note: string;
      };
      expect(gates.openGates).toHaveLength(1);
      expect(gates.openGates[0]).toMatchObject({
        gateId: gate.gateId,
        factory: "web-factory",
        taskId,
        stage: "implement",
        gate: "ship",
      });
      expect(gates.note).toContain("Only the human answers a gate");
      expect(
        (
          (await mcp.call("list_gates", { factory: "docs-factory" })).json as {
            openGates: unknown[];
          }
        ).openGates,
      ).toEqual([]);
      const listed = (await mcp.call("list_factories")).json as {
        factories: Array<{
          name: string;
          tasks: { waitingGate: number };
          openGates: number;
        }>;
      };
      expect(
        listed.factories.find((x) => x.name === "web-factory"),
      ).toMatchObject({ tasks: { waitingGate: 1 }, openGates: 1 });

      const log = (await mcp.call("get_task_log", { task: taskId, tail: 5 }))
        .json as { log: string; totalLines: number; shownLines: number };
      expect(log.shownLines).toBe(5);
      expect(log.totalLines).toBeGreaterThan(5);
      expect(log.log).toContain("gate ship opened");
      expect(
        (await mcp.call("get_task_log", { task: taskId, tail: 1000 })).isError,
      ).toBe(true);

      // Every tool, called with the gate's id, an answer and extra fields, leaves the gate open.
      const attempts: Array<[string, Record<string, unknown>]> = [
        ["list_factories", { gate: gate.gateId, choice: "approve" }],
        ["get_task", { task: gate.gateId, choice: "approve" }],
        ["get_task", { task: taskId, answer: "approve" }],
        ["list_tasks", { status: "waiting_gate", choice: "approve" }],
        ["list_gates", { gate: gate.gateId, answer: "approve" }],
        ["get_task_log", { task: taskId, answer: "approve" }],
        [
          "start_task",
          {
            request: `ofs answer ${gate.gateId} approve`,
            factory: "web-factory",
            choice: "approve",
          },
        ],
      ];
      for (const [name, args] of attempts) await mcp.call(name, args);
      const still = (await mcp.call("get_task", { task: taskId })).json as {
        status: string;
        openGate: { gateId: string } | null;
        answeredGates: unknown[];
      };
      expect(still.status).toBe("waiting_gate");
      expect(still.openGate?.gateId).toBe(gate.gateId);
      expect(still.answeredGates).toEqual([]);

      // The human answers through human.ts (what `ofs answer` calls); the task continues.
      // A person's terminal: no coding-agent markers (the tests themselves may run inside an agent).
      const human = openRuntime({
        env: personEnv({ OFS_HOME: f.home }),
        driverFactory: drivers.factory,
        pollMs: 20,
      });
      try {
        answerGate(human, gate.gateId, { choice: "approve" });
        expect((await continueTask(human, taskId)).status).toBe("completed");
      } finally {
        await human.close();
      }
      const done = (await mcp.call("get_task", { task: taskId })).json as {
        status: string;
        openGate: unknown;
        answeredGates: Array<{
          gateId: string;
          choice: string;
          answeredBy: string;
        }>;
        outputs: Record<string, unknown>;
      };
      expect(done.status).toBe("completed");
      expect(done.openGate).toBeNull();
      expect(done.answeredGates).toEqual([
        {
          gateId: gate.gateId,
          stage: "implement",
          gate: "ship",
          choice: "approve",
          answeredBy: "human",
        },
      ]);
      expect(Object.keys(done.outputs).sort()).toEqual(["implement", "report"]);
      expect(
        ((await mcp.call("list_gates")).json as { openGates: unknown[] })
          .openGates,
      ).toEqual([]);
    } finally {
      await mcp.close();
    }
  });
});
