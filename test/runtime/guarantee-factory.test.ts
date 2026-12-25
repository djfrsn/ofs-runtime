/**
 * `examples/guarantees/factory` end to end with the scripted agent and the real checker: a broken
 * guarantee goes back to `implement`, one that could not be measured goes on, and the findings
 * with the number before the change are in the log, `ofs show`, the control room's API and the
 * MCP record (docs/guarantees.md).
 */
import { cpSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { agentTaskRecord } from "../../src/mcp/records.js";
import { ReadHome } from "../../src/runtime/read.js";
import type {
  TaskResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  makeRepo,
  parseJson,
  present,
  taskIdFrom,
  useTemp,
  saysOf,
} from "./helpers.js";

const temp = useTemp();
const EXAMPLE = fileURLToPath(
  new URL("../../examples/guarantees/factory", import.meta.url),
);
const CHECK = new URL("../../guarantees/check.mjs", import.meta.url);

const Shown = z.object({ findings: z.json().optional() });

/** What the agent leaves in the application's file `number` at each visit of `implement`. */
const implement = (...numbers: string[]): FakeRule[] =>
  numbers.map((number, i) => ({
    kind: "stage",
    stage: "implement",
    visit: i + 1,
    reply: reply.done({ summary: "changed the number" }, { files: { number } }),
  }));
const REPORT: FakeRule = {
  kind: "stage",
  stage: "report",
  reply: reply.done({ report: "done" }),
};

/** A task of the example on an application whose number is 41 and may get worse by 5%. */
async function run(...numbers: string[]) {
  const home = temp("home");
  const factory = join(temp("factory"), "guarantee-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example/demo-app.git",
  );
  mkdirSync(join(repo, "guarantees"));
  // The application's copy of the checker, which needs the `yaml` package of this repository.
  writeFileSync(
    join(repo, "guarantees", "check.mjs"),
    `import ${JSON.stringify(pathToFileURL(fileURLToPath(CHECK)).href)};\n`,
  );
  writeFileSync(
    join(repo, "measure.mjs"),
    'import { readFileSync } from "node:fs";\nconsole.log(readFileSync("number", "utf8"));\n',
  );
  writeFileSync(join(repo, "number"), "41");
  const speed = {
    id: "speed",
    says: "It gets no slower.",
    kind: "ratchet",
    direction: "lower",
    pin: "base",
    tolerance: "5%",
    measure: {
      run: ["node", "measure.mjs"],
      unit: "ms",
    },
  };
  writeFileSync(
    join(repo, "guarantees.yaml"),
    stringify({ version: 1, guarantees: [speed] }),
  );
  gitIn(repo, "add", ".");
  gitIn(repo, "commit", "-q", "-m", "an application with a guarantee");
  const base = gitIn(repo, "rev-parse", "HEAD");
  const drivers = fakeDrivers([...implement(...numbers), REPORT]);
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${repo}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const ran = await cli(["run", "Change the number."], {
    home,
    cwd: repo,
    driverFactory: drivers.factory,
  });
  const taskId = taskIdFrom(ran.out);
  expect(ran.out + ran.err).toMatch(saysOf(taskId, "completed"));
  const turns = drivers.calls().filter((t) => t.kind === "stage");
  return { home, taskId, turns, base, repo };
}

const show = async (home: string, taskId: string) =>
  parseJson(Shown, (await cli(["show", taskId, "--json"], { home })).out)
    .findings;

describe("examples/guarantees/factory", () => {
  it("validates", async () => {
    const r = await cli(["validate", EXAMPLE], { home: temp("home") });
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
  });

  it("sends a broken guarantee back to implement, and every read has the last run", async () => {
    const { home, taskId, turns, base, repo } = await run("53", "42");
    expect(turns.map((t) => t.meta.stage)).toEqual([
      "implement",
      "implement",
      "report",
    ]);
    // What came back says what is broken, and by how much.
    expect(present(turns[1], "the second visit").prompt).toContain(
      "53 ms is worse than the 41 ms at the base with its tolerance of 5%",
    );
    const last = {
      runs: 2,
      stage: "guarantees",
      visit: 2,
      kind: "command",
      name: "stage guarantees",
      base,
      findings: [
        {
          id: "speed",
          status: "kept",
          before: 41,
          measured: 42,
          pin: 41,
          unit: "ms",
        },
      ],
    };
    expect(await show(home, taskId)).toMatchObject(last);
    const text = (await cli(["show", taskId], { home })).out;
    expect(text).toContain("  findings (run 2, stage guarantees, visit 2, at ");
    expect(text).toContain(
      "    kept: speed: before 41 ms, now 42 ms, pin 41 ms. ",
    );
    const read = new ReadHome({ env: { ...process.env, OFS_HOME: home } });
    const server = await startAppServer({
      home: read,
      port: 0,
      webRoot: PAGE_ROOT,
    });
    try {
      const page = await json<TaskResponse>(server.port, `/api/task/${taskId}`);
      expect(page.task.findings).toMatchObject(last);
      // The list has the counts of the last run alone: the first one broke.
      const { tasks } = await json<TasksResponse>(server.port, "/api/tasks");
      expect(tasks).toMatchObject([
        { id: taskId, guarantees: { kept: 1, broken: 0, error: 0 } },
      ]);
      expect((await agentTaskRecord(read, taskId)).findings).toMatchObject(
        last,
      );
    } finally {
      await server.close();
      read.close();
    }
    // Two runs of the checker, and no worktree of theirs beside the task's own.
    expect(gitIn(repo, "worktree", "list")).not.toContain("guarantees-base-");
  });

  it("goes on when a guarantee could not be measured", async () => {
    const { home, taskId, turns } = await run("not a number");
    expect(turns.map((t) => t.meta.stage)).toEqual(["implement", "report"]);
    expect(await show(home, taskId)).toMatchObject({
      runs: 1,
      findings: [{ status: "error", before: 41, measured: null }],
    });
  });
});

describe("a task of a factory that declares no findings", () => {
  it("has no such field in any read", async () => {
    const home = temp("home");
    const example = fileURLToPath(
      new URL("../../examples/command-factory", import.meta.url),
    );
    const repo = makeRepo(
      join(temp("app"), "app"),
      "git@github.com:example/demo-app.git",
    );
    const factory = join(temp("factory"), "command-factory");
    cpSync(example, factory, { recursive: true });
    await cli(["register", factory, "--checkout", `example/demo-app=${repo}`], {
      home,
    });
    const ran = await cli(["run", "Change the number."], {
      home,
      cwd: repo,
      driverFactory: fakeDrivers([...implement("1"), REPORT]).factory,
    });
    const taskId = taskIdFrom(ran.out);
    expect(ran.out + ran.err).toContain("completed");
    const shown = (await cli(["show", taskId, "--json"], { home })).out;
    expect(shown).not.toContain('"findings"');
    expect((await cli(["log", taskId], { home })).out).not.toContain(
      "findings of",
    );
  });
});
