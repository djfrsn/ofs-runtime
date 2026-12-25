/**
 * A task's friendly name (`ofs run --name`, D-names-1): where it is shown and returned, what a
 * task without one looks like, the names that are refused, and `ofs gates` with its older name
 * `ofs inbox`. And `ofs rename`, which changes it later.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { agentGate, agentTask } from "../../src/mcp/records.js";
import { listOpenGates, listTasks, ReadHome } from "../../src/runtime/read.js";
import type {
  InboxResponse,
  OverviewResponse,
  TaskResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import { logOf } from "../review/helpers.js";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import {
  cli,
  parseJson,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
} from "./helpers.js";
import {
  KEY,
  scratchHome,
  startKeyed,
  type Scratch,
} from "./ticket-helpers.js";

const temp = useTemp();
const NAME = "Fix login";

const Named = z.looseObject({ name: z.string().optional() });
/** What `ofs run --json` prints when the run ends: the outcome is the `RunSummary`. */
const Ran = z.looseObject({ outcome: Named });
const Listed = z.looseObject({ id: z.string(), name: z.string().optional() });
const Gate = z.looseObject({ taskId: z.string(), name: z.string().optional() });

/** Starts a task with `--name` and these further flags; it stops at the `ship` gate. */
async function startNamed(s: Scratch, ...flags: string[]): Promise<string> {
  const run = await s.run([
    "run",
    "the login fails",
    "--factory",
    s.factory,
    "--name",
    NAME,
    ...flags,
  ]);
  expect(run.code, run.err).toBe(0);
  return taskIdFrom(run.out);
}

const out = async (s: Scratch, ...args: string[]): Promise<string> => {
  const run = await s.run(args);
  expect(run.code, run.err).toBe(0);
  return run.out;
};

describe("a task started with --name", () => {
  it("has it in ofs tasks, ofs show and ofs gates, printed and as JSON", async () => {
    const s = await scratchHome(temp, "named");
    const id = await startNamed(s);
    const both = await startNamed(s, "--ticket", KEY);

    const rows = parseJson(z.array(Listed), await out(s, "tasks", "--json"));
    expect(rows.find((t) => t.id === id)?.name).toBe(NAME);
    const listed = await out(s, "tasks");
    expect(listed).toContain(`${id}  ${NAME.padEnd(12)}  waiting_gate`);
    // The ticket names the task in a command, so it stays in the list beside the name.
    expect(listed).toContain(`${both}  ${NAME} (${KEY})  waiting_gate`);

    expect(parseJson(Named, await out(s, "show", id, "--json")).name).toBe(
      NAME,
    );
    expect(await out(s, "show", id)).toContain(`  name: ${NAME}\n`);

    const gates = parseJson(z.array(Gate), await out(s, "gates", "--json"));
    expect(gates.find((g) => g.taskId === id)?.name).toBe(NAME);
    const open = await out(s, "gates");
    expect(open).toContain(`task ${id} "${NAME}" / stage implement`);
    expect(open).toContain(`task ${both} "${NAME}" (ticket ${KEY}) / stage`);
  });

  it("has it in the outcome of ofs run, printed and as JSON, and in ofs log", async () => {
    const s = await scratchHome(temp, "outcome");
    const start = ["run", "the login fails", "--factory", s.factory];
    const flags = ["--name", NAME, "--ticket", KEY];

    const printed = await out(s, ...start, ...flags);
    const id = taskIdFrom(printed);
    const named = `task ${id} "${NAME}"`;
    expect(printed).toContain(`${named} (ticket ${KEY}) waits at a gate\n`);
    expect(await out(s, "log", id)).toContain(
      `${named} in ${s.factory} (ticket ${KEY})\n`,
    );

    const ended = await out(s, ...start, ...flags, "--json");
    expect(parseJson(Ran, ended).outcome.name).toBe(NAME);
    const plain = await out(s, ...start, "--json");
    expect(parseJson(Ran, plain).outcome).not.toHaveProperty("name");
  });

  it("has it in the MCP records and in the control room's API", async () => {
    const s = await scratchHome(temp, "read");
    const id = await startNamed(s);
    const home = new ReadHome({ env: personEnv({ OFS_HOME: s.home }) });
    const server = await startAppServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
    });
    try {
      expect(listTasks(home).map((t) => agentTask(t).name)).toEqual([NAME]);
      expect(listOpenGates(home).map((g) => agentGate(g).name)).toEqual([NAME]);

      const { port } = server;
      const tasks = await json<TasksResponse>(port, "/api/tasks");
      expect(tasks.tasks.map((t) => t.name)).toEqual([NAME]);
      const page = await json<TaskResponse>(port, `/api/task/${id}`);
      expect(page.task.name).toBe(NAME);
      expect(page.task.openGates.map((g) => g.name)).toEqual([NAME]);
      const inbox = await json<InboxResponse>(port, "/api/inbox");
      expect(inbox.open.map((g) => g.name)).toEqual([NAME]);
      const overview = await json<OverviewResponse>(port, "/api/overview");
      expect(overview.gates.map((g) => g.name)).toEqual([NAME]);
    } finally {
      await server.close();
      home.close();
    }
  });

  it.each([
    ["", "may not be empty"],
    ["two\nlines", "one line"],
    ["x".repeat(101), "at most 100 characters"],
  ])("refuses the name %j before the task exists", async (name, why) => {
    const s = await scratchHome(temp, "refused");
    const run = await s.run([
      "run",
      "the login fails",
      "--factory",
      s.factory,
      "--name",
      name,
    ]);
    expect(run.code).toBe(2);
    expect(run.err).toContain(why);
    expect(await out(s, "tasks", "--json")).toBe("[]\n");
  });
});

const nameIn = async (s: Scratch, id: string) => {
  const rows = parseJson(z.array(Listed), await out(s, "tasks", "--json"));
  const shown = parseJson(Named, await out(s, "show", id, "--json"));
  return [rows.find((t) => t.id === id)?.name, shown.name];
};
const renames = async (s: Scratch, id: string) =>
  (await logOf(s.home, id))
    .filter(({ type }) => type === "task.renamed")
    .map(({ payload }) => payload);

describe("ofs rename", () => {
  it.each(["waiting_gate", "cancelled"])(
    "changes the name of a task that is %s, and an empty one takes it away",
    async (status) => {
      const s = await scratchHome(temp, "rename");
      const id = await startNamed(s, "--ticket", KEY);
      if (status === "cancelled") await out(s, "cancel", id);
      const before = await logOf(s.home, id);
      const kept = async () => ({
        ...parseJson(
          z.object({ ticket: z.string(), status: z.string() }),
          await out(s, "show", id, "--json"),
        ),
        ...z
          .object({ branch: z.string() })
          .parse((await logOf(s.home, id))[0]?.payload),
      });
      const asStarted = { ticket: KEY, status, branch: `ofs/${KEY}-${id}` };
      expect(await kept()).toEqual(asStarted);

      expect(await out(s, "rename", id, " Fix the sign-in ")).toBe(
        `task ${id} "Fix the sign-in" (ticket ${KEY}) in ${s.factory} has its new name\n`,
      );
      expect(await nameIn(s, id)).toEqual([
        "Fix the sign-in",
        "Fix the sign-in",
      ]);
      expect(await out(s, "show", id)).toContain("  name: Fix the sign-in\n");
      expect(await out(s, "log", id)).toContain(
        'task renamed "Fix the sign-in" by',
      );
      // The ticket, the branch it names and the status stay as they are.
      expect(await kept()).toEqual(asStarted);

      // Given twice, it writes nothing more.
      expect(await out(s, "rename", id, "Fix the sign-in")).toContain(
        "already has this name: nothing was changed",
      );
      expect(await out(s, "rename", id, "")).toContain("has no name any more");
      expect(await out(s, "rename", id, "  ")).toContain(
        "no name to take away",
      );
      expect(await nameIn(s, id)).toEqual([undefined, undefined]);
      expect(await out(s, "log", id)).toContain("task name taken away by");

      const who = {
        by: "human",
        channel: "cli",
        interactive: expect.any(Boolean),
        actor: expect.objectContaining({ kind: "person", via: "cli" }),
      };
      expect(await renames(s, id)).toEqual([
        { ...who, name: "Fix the sign-in" },
        who,
      ]);
      expect(await logOf(s.home, id)).toHaveLength(before.length + 2);
    },
  );

  it("changes the name of a task while an agent works on it, and the run goes on", async () => {
    const s = await scratchHome(temp, "rename-running");
    const script = scriptTable(sampleRules());
    const Shown = z.looseObject({ name: z.string(), status: z.string() });
    const during: z.infer<typeof Shown>[] = [];
    const run = await cli(
      ["run", "the login fails", "--factory", s.factory, "--name", NAME],
      {
        home: s.home,
        cwd: s.home,
        driverFactory: () =>
          new FakeAgent(async (turn) => {
            if (turn.meta.stage === "implement") {
              const id = turn.sessionKey.split(":")[0] ?? "";
              await out(s, "rename", id, "While it runs");
              const shown = await out(s, "show", id, "--json");
              during.push(parseJson(Shown, shown));
            }
            return script(turn);
          }),
      },
    );
    expect(run.code, run.err).toBe(0);
    expect(during).toEqual([
      expect.objectContaining({ name: "While it runs", status: "running" }),
    ]);
    const id = taskIdFrom(run.out);
    expect(await nameIn(s, id)).toEqual(["While it runs", "While it runs"]);
    expect(await renames(s, id)).toHaveLength(1);
  });

  it("is an agent's too, with no rule in the config, and refuses what --name refuses", async () => {
    const s = await scratchHome(temp, "rename-agent");
    const id = await startNamed(s);
    const agent = await cli(["rename", id, "By an agent"], {
      home: s.home,
      env: { CLAUDECODE: "1", OFS_ACTOR: "" },
    });
    expect(agent.code, agent.err).toBe(0);
    expect(await renames(s, id)).toEqual([
      expect.objectContaining({
        name: "By an agent",
        by: "agent",
        actor: expect.objectContaining({ kind: "agent" }),
      }),
    ]);
    for (const [name, why] of [
      ["two\nlines", "name: a name is one line"],
      ["x".repeat(101), "name: a name is at most 100 characters"],
    ] as const) {
      const run = await s.run(["rename", id, name]);
      expect(run.code).toBe(2);
      expect(run.err).toContain(why);
    }
    expect((await s.run(["rename", "t-none", "x"])).code).not.toBe(0);
    expect(await renames(s, id)).toHaveLength(1);
  });
});

/** A line of `ofs tasks` as it was before tasks had names. */
const row = (id: string, column: string, request: string) =>
  new RegExp(
    `^${id}  ${column.padEnd(12)}  waiting_gate  plain-factory  \\S+  ${request}$`,
  );

describe("a task started without --name", () => {
  it("is listed as before: its ticket or nothing in the column, and no field `name`", async () => {
    const s = await scratchHome(temp, "plain");
    const keyed = await startKeyed(s, "the slice", KEY);
    const plain = await startKeyed(s, "no slice of its own");

    const listed = (await out(s, "tasks")).split("\n");
    expect(listed[0]).toMatch(row(keyed, "0\\.2\\.5-2 {5}", "the slice"));
    expect(listed[1]).toMatch(row(plain, "", "no slice of its own"));

    const rows = parseJson(
      z.array(z.looseObject({})),
      await out(s, "tasks", "--json"),
    );
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r).not.toHaveProperty("name");

    expect(await out(s, "show", keyed)).not.toContain("  name:");
    const open = await out(s, "gates");
    expect(open).toContain(`task ${keyed} (ticket ${KEY}) / stage`);
    expect(open).toContain(`task ${plain} / stage`);
  });
});

/** Printed gates without their age, the only thing that differs between two reads of one gate. */
const ageless = (text: string) =>
  text.replace(/\(open \w+\)/, "").replace(/"ageSeconds": \d+/, "");

describe("ofs gates and its older name ofs inbox", () => {
  it("print the same open gates", async () => {
    const s = await scratchHome(temp, "alias");
    expect(await out(s, "gates")).toBe("no open gates\n");
    expect(await out(s, "inbox")).toBe("no open gates\n");

    const id = await startNamed(s);
    for (const flags of [[], ["--json"]]) {
      const gates = await out(s, "gates", ...flags);
      expect(gates).toContain(id);
      expect(ageless(await out(s, "inbox", ...flags))).toBe(ageless(gates));
    }
  });
});
