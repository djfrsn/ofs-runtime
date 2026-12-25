/**
 * A task's friendly name (`ofs run --name`, 915): where it is shown and returned, what a
 * task without one gets from its request (1130), the names that are refused, and `ofs gates` with its older name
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
  stateDbOf,
  type Scratch,
} from "./ticket-helpers.js";
import { olderStore, tamper } from "./verify-helpers.js";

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
    expect(parseJson(Ran, plain).outcome.name).toBe("the login fails");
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

/** The first event of the task, which says its name and where that came from. */
const createdOf = async (s: Scratch, id: string) =>
  (await logOf(s.home, id))[0]?.payload;

/** Takes a field out of the event that created the task. */
const without = (task: string, field: string) =>
  `UPDATE events SET body = json_remove(body, '$.payload.${field}') WHERE type = 'task.created' AND task_id = '${task}'`;

describe("a task started without --name", () => {
  const REQUEST =
    "## The **login** fails\n\nAsked for by the owner. It says `401`.";
  const DERIVED = "The login fails";

  it("is named after its request in every reader, and its log says so", async () => {
    const s = await scratchHome(temp, "derived");
    const id = await startKeyed(s, REQUEST, KEY);
    expect(await createdOf(s, id)).toMatchObject({
      request: REQUEST,
      name: DERIVED,
      nameFrom: "derived",
    });
    expect(await nameIn(s, id)).toEqual([DERIVED, DERIVED]);
    for (const read of [["tasks"], ["show", id], ["gates"]])
      expect(await out(s, ...read, "--json")).toContain('"standIn": true');
    expect(await out(s, "tasks")).toContain(
      `${id}  ${DERIVED} (${KEY})  waiting_gate`,
    );
    expect(await out(s, "show", id)).toContain(`  name: ${DERIVED}\n`);
    expect(await out(s, "gates")).toContain(`task ${id} "${DERIVED}" (ticket`);
    expect(await out(s, "log", id)).toContain(
      `(name "${DERIVED}", derived from the request)`,
    );
    const home = new ReadHome({ env: personEnv({ OFS_HOME: s.home }) });
    const server = await startAppServer({ home, port: 0, webRoot: PAGE_ROOT });
    try {
      expect(listTasks(home).map((t) => agentTask(t).name)).toEqual([DERIVED]);
      expect(listOpenGates(home).map((g) => agentGate(g).name)).toEqual([
        DERIVED,
      ]);
      const tasks = await json<TasksResponse>(server.port, "/api/tasks");
      expect(tasks.tasks).toEqual([
        expect.objectContaining({ name: DERIVED, ticket: KEY, standIn: true }),
      ]);
      const page = await json<TaskResponse>(server.port, `/api/task/${id}`);
      expect(page.task).toMatchObject({ name: DERIVED, standIn: true });
      // The same words, given by a person, are a title.
      await out(s, "rename", id, DERIVED);
      const after = await json<TasksResponse>(server.port, "/api/tasks");
      expect(after.tasks[0]).toMatchObject({ name: DERIVED, ticket: KEY });
      expect(after.tasks[0]).not.toHaveProperty("standIn");
    } finally {
      await server.close();
      home.close();
    }
  });

  it("takes a new name like any other, and the log tells the three apart", async () => {
    const s = await scratchHome(temp, "derived-renamed");
    const derived = await startKeyed(s, REQUEST);
    const given = await startNamed(s);
    expect(await createdOf(s, given)).toMatchObject({ nameFrom: "given" });
    expect(await out(s, "log", given)).toContain(`(name "${NAME}", given)`);

    await out(s, "rename", derived, "Sign-in is broken");
    expect(await nameIn(s, derived)).toEqual([
      "Sign-in is broken",
      "Sign-in is broken",
    ]);
    const log = await out(s, "log", derived);
    expect(log).toContain(`(name "${DERIVED}", derived from the request)`);
    expect(log).toContain('task renamed "Sign-in is broken" by');
    await out(s, "rename", derived, "");
    expect(await nameIn(s, derived)).toEqual([undefined, undefined]);
  });

  it("has no name when its request says nothing one can be made of, and runs as before", async () => {
    const s = await scratchHome(temp, "nameless");
    const id = await startKeyed(s, "https://example.test/issues/7", KEY);
    const payload = await createdOf(s, id);
    expect(payload).not.toHaveProperty("name");
    expect(payload).not.toHaveProperty("nameFrom");
    expect(await out(s, "tasks")).toContain(
      `${id}  ${KEY.padEnd(12)}  waiting_gate`,
    );
    expect(await out(s, "show", id)).not.toContain("  name:");
    expect(await out(s, "gates")).toContain(`task ${id} (ticket ${KEY}) / st`);
  });

  it("stays as it was when its log is from before names were derived", async () => {
    const s = await scratchHome(temp, "old-log");
    const id = await startKeyed(s, REQUEST, KEY);
    const named = await startNamed(s);
    // What an older runtime wrote: no name for the one, no word of its origin for the other.
    tamper(stateDbOf(s), [
      "DROP TRIGGER events_no_update",
      without(id, "name"),
      without(id, "nameFrom"),
      without(named, "nameFrom"),
    ]);
    olderStore(stateDbOf(s));
    expect(await nameIn(s, id)).toEqual([undefined, undefined]);
    expect(await nameIn(s, named)).toEqual([NAME, NAME]);
    for (const old of [id, named])
      expect(await out(s, "log", old)).not.toContain("(name");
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
