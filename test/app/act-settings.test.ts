/**
 * Changing a setting of the machine from the control room (docs/ui/settings.md): how many tasks
 * run at once, and where a factory is read from. What starts next follows it with no restart, the
 * rest of `config.yaml` stays as it is written, a person alone does it, and it is recorded.
 */
import { EventEmitter, once } from "node:events";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  OPEN_CONFIG,
  PARALLEL_TASKS_PATH,
  SettingChanged,
  SOURCE_PATH,
} from "../../src/app/act-settings.js";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { readConfig } from "../../src/registry/config.js";
import { startTask } from "../../src/runtime/api.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  EDITED,
  editReport,
  factoryRepo,
  machine,
  register,
  REPORT,
  started,
} from "../runtime/factory-source-helpers.js";
import { PATIENT } from "../runtime/found-work-kit.js";
import {
  cli,
  personEnv,
  present,
  sampleRules,
  useTemp,
  writeFactory,
} from "../runtime/helpers.js";
import {
  AGENT,
  declare,
  PERSON,
  refusal,
  room,
  type Sent,
} from "./act-helpers.js";

const temp = useTemp();

const said = (sent: Sent) => {
  expect(sent.status, sent.body).toBe(200);
  return SettingChanged.parse(JSON.parse(sent.body));
};

const configFile = (home: string) => join(home, "config.yaml");

const Line = z.looseObject({ id: z.string(), at: z.string() });

/** The lines of the record, without what differs on every run. */
function recordOf(home: string) {
  const file = join(home, "setting-changes.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => {
      const { id, at, ...rest } = Line.parse(JSON.parse(line));
      expect(id).not.toBe("");
      expect(Date.parse(at)).not.toBeNaN();
      return rest;
    });
}

const SAM = { kind: "person", name: "sam", via: "control-room" };

describe("how many tasks run at once", () => {
  it("is followed by a task that waits already, without a restart", async () => {
    const home = temp("home");
    const factory = writeFactory(temp("one"), {
      name: "one-factory",
      repositories: [],
    });
    expect((await cli(["register", factory], { home })).code).toBe(0);
    const r = await room(home);
    said(await r.act(PARALLEL_TASKS_PATH, { parallelRuns: 1 }));

    const agent = new FakeAgent(scriptTable(sampleRules()));
    const gate = new EventEmitter();
    const held = once(gate, "let go");
    let turns = 0;
    const runtime = openRuntime({
      env: personEnv({ OFS_HOME: home }),
      pollMs: 5,
      // The first turn of all is held, so the first task keeps the one slot there is.
      driverFactory: () => ({
        runTurn: async (request) => {
          turns += 1;
          if (turns === 1) await held;
          return agent.runTurn(request);
        },
        close: () => agent.close(),
      }),
    });
    try {
      const first = startTask(runtime, {
        request: "first",
        factory: "one-factory",
      });
      await expect.poll(() => turns, { timeout: PATIENT }).toBe(1);
      let waits = "";
      const second = startTask(runtime, {
        request: "second",
        factory: "one-factory",
        onWait: (line) => {
          waits = line;
        },
      });
      await expect
        .poll(() => waits, { timeout: PATIENT })
        .toContain("limit 1 at a time");
      expect(turns).toBe(1);
      said(await r.act(PARALLEL_TASKS_PATH, { parallelRuns: 2 }));
      // It runs to its gate while the first still holds its slot.
      expect((await second).outcome?.status).toBe("waiting_gate");
      gate.emit("let go");
      expect((await first).outcome?.status).toBe("waiting_gate");
    } finally {
      gate.emit("let go");
      await runtime.close();
    }
  });

  it("changes the one number in the file, once, and is recorded", async () => {
    const home = temp("home");
    const text =
      "# mine\nlimits:\n  parallelRuns: 2 # quiet at night\n\ncheckouts: {} # none\n";
    writeFileSync(configFile(home), text);
    const r = await room(home);
    const change = { parallelRuns: 4 };
    expect(said(await r.act(PARALLEL_TASKS_PATH, change)).changed).toBe(true);
    expect(readFileSync(configFile(home), "utf8")).toBe(
      text.replace("parallelRuns: 2", "parallelRuns: 4"),
    );
    // Sent twice, it does nothing the second time.
    expect(said(await r.act(PARALLEL_TASKS_PATH, change)).changed).toBe(false);
    const line = { setting: "parallel-tasks", from: 2, to: 4, actor: SAM };
    expect(recordOf(home)).toEqual([
      { ...line, state: "asked" },
      { ...line, state: "done" },
    ]);
  });

  it("says in words why a file cannot be changed, and leaves it", async () => {
    const home = temp("home");
    const r = await room(home);
    for (const [text, says] of [
      ["checkouts: {}\n...\n", /change it by hand/],
      ["limits: { parallelRuns: 0 }\n", /config\.yaml is invalid/],
    ] as const) {
      writeFileSync(configFile(home), text);
      const sent = await r.act(PARALLEL_TASKS_PATH, { parallelRuns: 3 });
      expect(sent.status, sent.body).toBe(422);
      expect(refusal(sent)).toMatchObject({
        error: expect.stringMatching(says),
        command: OPEN_CONFIG,
      });
      expect(readFileSync(configFile(home), "utf8")).toBe(text);
    }
    expect(recordOf(home).map(({ state }) => state)).toEqual([
      "asked",
      "refused",
    ]);
    for (const body of [{}, { parallelRuns: 0 }, { parallelRuns: 1.5 }])
      expect((await r.act(PARALLEL_TASKS_PATH, body)).status).toBe(400);
  });
});

describe("where a factory is read from", () => {
  it("is a branch for the tasks started afterwards, and no running task changes", async () => {
    const repo = factoryRepo(temp("repo"), "shop-factory");
    const m = machine(temp, "source", "shop-factory");
    expect((await register(m, repo)).code).toBe(0);
    // The checkout says something else than its branch.
    editReport(repo);
    const file = configFile(m.home);
    const written = `# the shop\n${readFileSync(file, "utf8")}`;
    writeFileSync(file, written);
    const before = await started(m);

    const r = await room(m.home);
    const [entry] = readConfig(personEnv({ OFS_HOME: m.home })).factories;
    const { id: factory } = present(entry, "the factory");
    const onMain = { factory, from: "branch", branch: "main" };
    expect(said(await r.act(SOURCE_PATH, onMain)).changed).toBe(true);
    expect(said(await r.act(SOURCE_PATH, onMain)).changed).toBe(false);
    expect(readFileSync(file, "utf8")).toContain("# the shop\n");

    const after = await started(m);
    expect((await m.show(before.taskId)).factorySource?.source).toBe(
      "worktree",
    );
    expect((await m.show(after.taskId)).factorySource).toMatchObject({
      source: "branch",
      branch: "main",
    });
    // Each goes on with the files it was started with.
    for (const { gateId } of [before, after])
      expect((await m.run(["answer", gateId, "approve"])).code).toBe(0);
    const [old = "", next = ""] = m.reportPrompts();
    expect(old).toContain(EDITED);
    expect(next).toContain(REPORT);

    // Back to the checkout, and the file is as the person wrote it.
    said(await r.act(SOURCE_PATH, { factory, from: "checkout" }));
    expect(readFileSync(file, "utf8")).toBe(written);
    expect(recordOf(m.home)).toMatchObject([
      { state: "asked", from: "checkout", to: "branch main", factory },
      { state: "done", setting: "factory-source", actor: SAM },
      { state: "asked", from: "branch main", to: "checkout" },
      { state: "done" },
    ]);
  });

  it("is refused in words for a branch that is not there, with the command", async () => {
    const repo = factoryRepo(temp("repo"), "shop-factory");
    const m = machine(temp, "refused", "shop-factory");
    expect((await register(m, repo)).code).toBe(0);
    const before = readFileSync(configFile(m.home), "utf8");
    const [entry] = readConfig(personEnv({ OFS_HOME: m.home })).factories;
    const { id: factory } = present(entry, "the factory");
    const r = await room(m.home);
    const sent = await r.act(SOURCE_PATH, {
      factory,
      from: "branch",
      branch: "gone",
    });
    expect(sent.status, sent.body).toBe(422);
    expect(refusal(sent)).toMatchObject({
      error: expect.stringMatching(/no branch gone/),
      command: "ofs register <path> --branch gone",
    });
    expect(sent.body).not.toContain(repo);
    expect(readFileSync(configFile(m.home), "utf8")).toBe(before);
    const nowhere = { factory: "nowhere", from: "checkout" };
    expect((await r.act(SOURCE_PATH, nowhere)).status).toBe(404);
  });
});

it("is a person's act alone: an agent, a delegate and a read-only room change nothing", async () => {
  const home = temp("home");
  const factory = writeFactory(temp("one"), {
    name: "one-factory",
    repositories: [],
  });
  expect((await cli(["register", factory], { home })).code).toBe(0);
  declare(home, { "foreman-bot": { accept: [] } });
  const before = readFileSync(configFile(home), "utf8");
  const [entry] = readConfig(personEnv({ OFS_HOME: home })).factories;
  const id = present(entry, "the factory").id;
  const plugin = { factory: id, plugin: "example.one" };
  const acts = [
    [PARALLEL_TASKS_PATH, { parallelRuns: 9 }],
    [SOURCE_PATH, { factory: id, from: "branch", branch: "main" }],
    ["/api/act/plugins/disable", plugin],
    [
      "/api/act/plugins/enable",
      { ...plugin, permissions: [], events: [], credentials: [] },
    ],
  ] as const;
  for (const who of [
    AGENT,
    { CLAUDECODE: "1", OFS_ACTOR: "" },
    { OFS_AGENT_SESSION: "1" },
  ]) {
    const r = await room(home, who);
    for (const [path, body] of acts) {
      const sent = await r.act(path, body);
      expect([path, sent.status, sent.body]).toEqual([path, 403, sent.body]);
      expect(refusal(sent).command).toBeTruthy();
    }
  }
  const readOnly = await room(home, PERSON, { readOnly: true });
  for (const [path, body] of acts)
    expect((await readOnly.act(path, body, "x")).status).toBe(403);
  expect(readFileSync(configFile(home), "utf8")).toBe(before);
  expect(recordOf(home)).toEqual([]);
});
