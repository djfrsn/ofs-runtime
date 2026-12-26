// @module-tag protection
/**
 * The MCP server over a real MCP client connection (in memory): every tool, factory selection by
 * `cwd`, errors, the exact tool list, and auto-start on and off. A task started through MCP that
 * reaches a gate which only the human-only module can answer is in `gate.test.ts`.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { makeRepo, useTemp } from "../runtime/helpers.js";
import {
  connect,
  FactoryList,
  homeEnv,
  StartResult,
  TaskList,
  twoFactories,
  type Connected,
} from "./helpers.js";

const temp = useTemp();

const EXPECTED_TOOLS = [
  "get_task",
  "get_task_log",
  "list_factories",
  "list_gates",
  "list_tasks",
  "rename_task",
  "start_task",
];

/** The tool list the plugin eval's mocks carry. */
const SavedTools = z.looseObject({
  tools: z.array(
    z.looseObject({
      name: z.string(),
      description: z.string().optional(),
      inputSchema: z.json(),
    }),
  ),
});

/** start_task errors: a directory that is neither a factory nor a checkout, an unknown name, an unknown stage. */
async function expectStartErrors(mcp: Connected): Promise<void> {
  const nowhere = await mcp.call("start_task", {
    name: "Fix the bug",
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
    name: "Fix the bug",
    request: "x",
    cwd: makeRepo(
      join(temp("repo"), "other"),
      "git@github.com:acme-test/other.git",
    ),
  });
  expect(noMatch.isError).toBe(true);
  expect(noMatch.text).toContain("no registered factory drives");
  const unknown = await mcp.call("start_task", {
    name: "Fix the bug",
    request: "x",
    factory: "nope-factory",
  });
  expect(unknown.isError).toBe(true);
  expect(unknown.text).toContain(
    'no registered factory matches "nope-factory"',
  );
  expect(unknown.text).toContain("docs-factory");
  const badStage = await mcp.call("start_task", {
    name: "Fix the bug",
    request: "x",
    factory: "web-factory",
    stage: "nope",
  });
  expect(badStage).toMatchObject({ isError: true });
  expect(badStage.text).toContain(
    "nope is not a stage of web-factory; stages: implement, report",
  );
}

describe("ofs MCP server: tool list", () => {
  it("offers exactly the start, rename and read tools, none that answers, cancels, retries, registers or configures", async () => {
    const mcp = await connect({ home: temp("home") });
    try {
      const { tools } = await mcp.client.listTools();
      // The plugin eval's mocks carry this list (`_tools.json`), so the model sees the real schemas there.
      const saved = SavedTools.parse(
        JSON.parse(
          readFileSync(
            new URL(
              "../../plugin/evals/mocks/ofs/_tools.json",
              import.meta.url,
            ),
            "utf8",
          ),
        ),
      );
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
      expect(tools.map((t) => t.name).toSorted()).toEqual(EXPECTED_TOOLS);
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
        const props = Object.keys(tool.inputSchema.properties ?? {});
        for (const p of props)
          expect(p).not.toMatch(/answer|choice|gate|approve|config|autoStart/i);
        if (!["start_task", "rename_task"].includes(tool.name))
          expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      }
      const startTool = tools.find((t) => t.name === "start_task");
      if (!startTool) throw new Error("no start_task tool");
      const startProps = Object.keys(
        startTool.inputSchema.properties ?? {},
      ).toSorted();
      expect(startProps).toEqual([
        "branch",
        "criteria",
        "cwd",
        "documents",
        "effort",
        "factory",
        "landsIn",
        "name",
        "onto",
        "request",
        "stage",
        "ticket",
      ]);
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
      expect(FactoryList.parse(factories.json).hint).toContain("ofs register");
      expect((await mcp.call("list_tasks")).json).toMatchObject({ tasks: [] });
      expect((await mcp.call("list_gates")).json).toMatchObject({
        openGates: [],
      });
      const started = await mcp.call("start_task", {
        name: "Fix the bug",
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
    const f = await twoFactories(temp);
    const mcp = await connect({
      home: f.home,
      cwd: temp("elsewhere"),
      spawnPid: process.pid,
    });
    try {
      const listed = FactoryList.parse((await mcp.call("list_factories")).json);
      const { factories } = listed;
      const byName = Object.fromEntries(factories.map((x) => [x.name, x]));
      expect(byName["web-factory"]?.repositories).toEqual([
        { repository: "acme-test/web", checkout: f.webRepo },
      ]);
      expect(byName["docs-factory"]?.repositories).toEqual([
        { repository: "acme-test/docs", checkout: null },
      ]);
      expect(byName["web-factory"]).toMatchObject({
        tasks: { running: 0, queued: 0, waitingGate: 0, waitingRetry: 0 },
        openGates: 0,
      });

      const start = async (task: {
        request: string;
        [field: string]: string;
      }) =>
        StartResult.parse(
          (await mcp.call("start_task", { name: "Fix the bug", ...task })).json,
        );
      // By the git remote of the checkout at cwd (docs has no mapped checkout; its remote decides).
      const viaRemote = await start({
        request: "fix the docs typo",
        cwd: join(f.docsRepo),
      });
      expect(viaRemote.factory.name).toBe("docs-factory");
      expect(viaRemote.task).toMatchObject({
        status: "queued",
        factory: "docs-factory",
        request: "fix the docs typo",
      });
      expect(viaRemote.task.taskId).toMatch(/^t-[a-z0-9]+$/);

      // By the checkout of web (and from a subfolder).
      const viaCheckout = await start({
        request: "fix the web bug",
        cwd: f.webRepo,
      });
      expect(viaCheckout.factory.name).toBe("web-factory");
      // Inside the factory folder.
      const viaFolder = await start({
        request: "from the factory folder",
        cwd: join(f.webDir, "workers"),
      });
      expect(viaFolder.factory.name).toBe("web-factory");
      // By name, with an entry stage.
      const byFactory = await start({
        request: "report only",
        factory: "docs-factory",
        stage: "report",
      });
      expect(byFactory.factory.name).toBe("docs-factory");
      expect(
        (await mcp.call("get_task", { task: byFactory.task.taskId })).json,
      ).toMatchObject({ entryStage: "report", status: "queued" });

      // Errors: a directory that is neither a factory nor a checkout, an unknown name, an unknown stage.
      await expectStartErrors(mcp);

      // Listing and filtering.
      const all = TaskList.parse((await mcp.call("list_tasks")).json);
      // Newest first (tasks created in the same millisecond may tie, so compare as sets here).
      expect(all.tasks.map((t) => t.taskId).toSorted()).toEqual(
        [byFactory, viaFolder, viaCheckout, viaRemote]
          .map((s) => s.task.taskId)
          .toSorted(),
      );
      expect(all.tasks[all.tasks.length - 1]?.taskId).not.toBe(
        byFactory.task.taskId,
      );
      const docsOnly = TaskList.parse(
        (
          await mcp.call("list_tasks", {
            factory: "docs-factory",
            status: "queued",
          })
        ).json,
      );
      expect(docsOnly.tasks).toHaveLength(2);
      expect(
        TaskList.parse(
          (await mcp.call("list_tasks", { status: "completed" })).json,
        ).tasks,
      ).toEqual([]);
      const badStatus = await mcp.call("list_tasks", { status: "done" });
      expect(badStatus.isError).toBe(true);
      expect(
        (await mcp.call("list_tasks", { factory: "nope" })).text,
      ).toContain('no registered factory matches "nope"');
      const counts = FactoryList.parse((await mcp.call("list_factories")).json);
      expect(
        counts.factories.find((x) => x.name === "web-factory")?.tasks.queued,
      ).toBe(2);
    } finally {
      await mcp.close();
    }
  });

  it("returns the diagnostics of an invalid factory", async () => {
    const f = await twoFactories(temp);
    writeFileSync(
      join(f.docsDir, "factory.yaml"),
      'schemaVersion: "0.2.0"\nname: docs-factory\nblueprint: 3\n',
    );
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const result = await mcp.call("start_task", {
        name: "Fix the bug",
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
      const listed = FactoryList.parse((await mcp.call("list_factories")).json);
      expect(listed.factories.map((x) => x.name).toSorted()).toEqual([
        "docs-factory",
        "web-factory",
      ]);
    } finally {
      await mcp.close();
    }
  });
});

describe("ofs MCP server: the effort a task asks for", () => {
  it("records it, and refuses a level that is not a plain word", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const started = StartResult.parse(
        (
          await mcp.call("start_task", {
            name: "Fix the bug",
            request: "fix the bug",
            factory: "web-factory",
            effort: ["high", "reviewer=low"],
          })
        ).json,
      );
      expect(
        (await mcp.call("get_task", { task: started.task.taskId })).json,
      ).toMatchObject({ effort: { worker: "high", reviewer: "low" } });
      const refused = await mcp.call("start_task", {
        name: "Fix the bug",
        request: "fix the bug",
        factory: "web-factory",
        effort: ["very high"],
      });
      expect(refused.isError).toBe(true);
      expect(refused.text).toContain("effort:");
      expect(refused.text).toContain("is not a plain word");
    } finally {
      await mcp.close();
    }
  });
});

describe("ofs MCP server: auto-start", () => {
  it("starts one detached `ofs start --drain` when none runs, and only once for quick calls", async () => {
    const f = await twoFactories(temp);
    const mcp = await connect({
      home: f.home,
      spawnPid: process.pid,
      env: { CLAUDECODE: "1", CLAUDE_CODE_SESSION_ID: "parent-session" },
    });
    try {
      const first = StartResult.parse(
        (
          await mcp.call("start_task", {
            name: "Fix the bug",
            request: "one",
            factory: "web-factory",
          })
        ).json,
      );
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
      const second = StartResult.parse(
        (
          await mcp.call("start_task", {
            name: "Fix the bug",
            request: "two",
            factory: "web-factory",
          })
        ).json,
      );
      expect(second.runtimeProcess).toBe("started");
      expect(mcp.spawns).toHaveLength(1);
    } finally {
      await mcp.close();
    }
  });

  it("reports an already running runtime process and starts nothing", async () => {
    const f = await twoFactories(temp);
    const holder = openRuntime({ env: f.env });
    const lock = holder.machine.acquireRuntimeLock();
    expect(lock.held).toBeDefined();
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const result = StartResult.parse(
        (
          await mcp.call("start_task", {
            name: "Fix the bug",
            request: "one",
            factory: "web-factory",
          })
        ).json,
      );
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
    const f = await twoFactories(temp);
    updateConfig(f.env, (c) => {
      c.mcp.autoStart = false;
    });
    await registerFactory(f.webDir, { env: f.env });
    expect(readConfig(f.env).mcp.autoStart).toBe(false);
    const mcp = await connect({ home: f.home, spawnPid: process.pid });
    try {
      const result = StartResult.parse(
        (
          await mcp.call("start_task", {
            name: "Fix the bug",
            request: "one",
            factory: "web-factory",
          })
        ).json,
      );
      expect(result.runtimeProcess).toBe("not_running");
      expect(result.next).toContain("`ofs start`");
      expect(result.task.status).toBe("queued");
      expect(mcp.spawns).toEqual([]);
    } finally {
      await mcp.close();
    }
  });
});
