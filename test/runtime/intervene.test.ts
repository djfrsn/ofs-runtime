/**
 * `ofs note`: what was done to a task from outside the factory is one `task.intervened` in its log
 * and changes nothing else. What is checked here: the event of a take and of any other note, who may record and how the event names them, what is refused, a task a worker is
 * running, and every reader.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import { updateConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { ReadHome } from "../../src/runtime/read.js";
import type { DriverFactory } from "../../src/runtime/runtime.js";
import type { EventsPageResponse } from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { BESIDE } from "../helpers/beside.js";
import { connect } from "../mcp/helpers.js";
import { json as httpJson, PAGE_ROOT } from "../ui/helpers.js";
import {
  cli,
  gateIdFrom,
  gitIn,
  makeRepo,
  parseJson,
  personEnv,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
  type CliRun,
} from "./helpers.js";

const temp = useTemp("file");
const FACTORY = "take-factory";
const REPO = "acme-test/take";
const Event = z.looseObject({ type: z.string(), payload: z.looseObject({}) });
const Shown = z.looseObject({
  status: z.string(),
  position: z.unknown(),
  interventions: z.array(z.looseObject({ kind: z.string() })).optional(),
});

type Run = (
  args: string[],
  options?: { env?: NodeJS.ProcessEnv; interactive?: boolean },
) => Promise<CliRun>;

interface Scratch {
  home: string;
  run: Run;
  id: string;
  gate: string;
  /** The last commit of the task's branch: the one the runtime made of the stage's work. */
  head: string;
}

/** Drivers of the sample factory whose `report` stage always fails; `during` runs in each turn. */
function drivers(during: () => Promise<void>): DriverFactory {
  return (ctx) => {
    const fake = new FakeAgent(
      scriptTable(
        sampleRules([
          { kind: "stage", stage: "report", reply: { raw: "no result block" } },
        ]),
      ),
      { sessions: ctx.sessions },
    );
    return {
      async runTurn(request) {
        await during();
        return fake.runTurn(request);
      },
      close: () => fake.close(),
    };
  };
}

/** A task with one commit of its own that waits at the gate `ship`, in a scratch home. */
async function gated(
  during: (run: Run) => Promise<void> = () => Promise.resolve(),
): Promise<Scratch> {
  const home = temp("home");
  const env = personEnv({ OFS_HOME: home });
  const checkout = makeRepo(
    join(temp("repo"), "take"),
    `git@github.com:${REPO}.git`,
  );
  await registerFactory(
    writeFactory(temp("factory"), {
      name: FACTORY,
      repositories: [{ owner: "acme-test", name: "take" }],
    }),
    { env, checkouts: { [REPO]: checkout } },
  );
  updateConfig(env, (config) => {
    config.delegates = {
      "foreman-bot": { gates: [{ factory: "another-factory", gate: "ship" }] },
    };
  });
  const run: Run = (args, options = {}) =>
    cli(args, {
      home,
      cwd: home,
      driverFactory: drivers(() => during(run)),
      ...options,
      env: { OFS_ACTOR: "alex", ...options.env },
    });
  const started = await run([
    "run",
    "make a change",
    "--factory",
    FACTORY,
    "--ticket",
    "X-take",
  ]);
  expect(started.code, started.err).toBe(0);
  const id = taskIdFrom(started.out);
  const head = gitIn(checkout, "rev-parse", `ofs/X-take-${id}`);
  return { home, run, id, gate: gateIdFrom(started.out), head };
}

/** The same task after its next stage failed. */
async function failed(): Promise<Scratch> {
  const s = await gated();
  const answered = await s.run(["answer", s.gate, "approve"]);
  expect(answered.code, answered.out).toBe(1);
  return s;
}

async function events(s: Pick<Scratch, "run" | "id">) {
  const log = await s.run(["log", s.id, "--json"]);
  return log.out
    .trim()
    .split("\n")
    .map((line) => parseJson(Event, line));
}

const interventions = async (s: Pick<Scratch, "run" | "id">) =>
  (await events(s))
    .filter((e) => e.type === "task.intervened")
    .map((e) => e.payload);

/** The task as `ofs show` prints it. A gate's age is the clock's, not the task's: always 0 here. */
const shown = async (s: Scratch) => {
  const { out } = await s.run(["show", s.id, "--json"]);
  return parseJson(Shown, out.replace(/"ageSeconds": \d+/g, '"ageSeconds": 0'));
};

const alex = { kind: "person", name: "alex", via: "cli" };

describe("ofs note --kind take", BESIDE, () => {
  it("records the last commit of a failed task and the branch, and changes nothing else", async () => {
    const s = await failed();
    const before = await shown(s);
    expect(before.status).toBe("failed");
    const count = (await events(s)).length;

    const taken = await s.run([
      "note",
      s.id,
      "--kind",
      "take",
      "--branch",
      "rescue/x",
    ]);
    expect(taken.code, taken.err).toBe(0);
    expect(taken.out).toContain(
      `work taken to branch rescue/x at commit ${s.head.slice(0, 12)} in ${REPO}`,
    );
    expect(taken.out).toContain("the task is unchanged (failed)");

    expect(await interventions(s)).toEqual([
      {
        kind: "take",
        commit: s.head,
        repo: REPO,
        branch: "rescue/x",
        by: "human",
        channel: "cli",
        interactive: true,
        actor: alex,
      },
    ]);
    expect(await events(s)).toHaveLength(count + 1);
    const { interventions: recorded, ...after } = await shown(s);
    expect(recorded).toMatchObject([{ kind: "take", branch: "rescue/x" }]);
    expect(after).toEqual(before);
    expect((await s.run(["verify", s.id])).code).toBe(0);
  });

  it("takes a commit by its abbreviated id, and a task at a gate and a cancelled one", async () => {
    const s = await gated();
    const args = ["note", "X-take", "--kind", "take", "--branch", "rescue/x"];
    const named = [...args, "--commit", s.head.slice(0, 8), "why"];
    const atGate = await s.run(named);
    expect(atGate.code, atGate.err).toBe(0);
    expect((await shown(s)).status).toBe("waiting_gate");

    expect((await s.run(["cancel", s.id])).code).toBe(0);
    const cancelled = await s.run([...args, "--json"]);
    expect(JSON.parse(cancelled.out)).toMatchObject({
      task: s.id,
      intervention: { kind: "take", commit: s.head },
    });
    expect(await interventions(s)).toMatchObject([
      { commit: s.head, text: "why" },
      { commit: s.head },
    ]);
    // Of the commit its id and its repository, and never the folder of this machine it is in.
    expect(JSON.stringify(await interventions(s))).not.toContain(s.home);
    expect((await shown(s)).status).toBe("cancelled");
  });

  it("records the same by the old spelling `ofs take`, which says what to write", async () => {
    const s = await gated();
    const words = ["--branch", "rescue/x", "--commit", s.head.slice(0, 8)];
    const old = await s.run(["take", s.id, ...words, "--text", "why"]);
    expect(old.code, old.err).toBe(0);
    expect(old.err).toBe(
      'note: `ofs take` is an old spelling, gone in the next version; write `ofs note <task> ["<why>"] --kind take --branch <name> [--commit <sha>]`\n',
    );
    await s.run(["note", s.id, "why", "--kind", "take", ...words]);
    const [first, second] = await interventions(s);
    expect(first).toMatchObject({ kind: "take", commit: s.head, text: "why" });
    expect(second).toEqual(first);
  });

  it("refuses a commit that is nowhere and a branch that is no name, and records nothing", async () => {
    const s = await gated();
    const nowhere = await s.run([
      "note",
      s.id,
      "--kind",
      "take",
      "--branch",
      "rescue/x",
      "--commit",
      "dead1234",
    ]);
    expect(nowhere.code).toBe(2);
    expect(nowhere.err).toContain("is in none of the repositories");
    const blank = await s.run([
      "note",
      s.id,
      "--kind",
      "take",
      "--branch",
      "two words",
    ]);
    expect(blank.code).toBe(2);
    expect(blank.err).toContain('--branch "two words" is not a branch name');
    expect(await interventions(s)).toEqual([]);
  });

  it("refuses a task without a commit of its own, and says how to record it instead", async () => {
    const home = temp("home");
    await registerFactory(
      writeFactory(temp("factory"), { name: "plain", repositories: [] }),
      { env: personEnv({ OFS_HOME: home }) },
    );
    const run: Run = (args) =>
      cli(args, { home, driverFactory: drivers(() => Promise.resolve()) });
    const started = await run(["run", "work", "--factory", "plain"]);
    const id = taskIdFrom(started.out);
    const refused = await run([
      "note",
      id,
      "--kind",
      "take",
      "--branch",
      "rescue/x",
    ]);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("no commit of its own was found");
    expect(refused.err).toContain(`ofs note ${id}`);
    expect(await interventions({ run, id })).toEqual([]);
  });
});

describe("a task a worker is running", BESIDE, () => {
  it("refuses a take and says why, records a note, and goes on as it would have", async () => {
    const during: CliRun[] = [];
    const s = await gated(async (run) => {
      if (during.length > 0) return;
      during.push(
        await run(["note", "X-take", "--kind", "take", "--branch", "rescue/x"]),
        await run(["note", "X-take", "raised the limit", "--kind", "config"]),
      );
    });
    const [take, note] = during;
    expect(take?.code).toBe(2);
    expect(take?.err).toContain(
      `task ${s.id} is being run by a worker, which can still change its work`,
    );
    expect(note?.code, note?.err).toBe(0);
    expect(await interventions(s)).toMatchObject([
      { kind: "config", text: "raised the limit" },
    ]);
    expect((await shown(s)).status).toBe("waiting_gate");
    expect((await s.run(["verify", s.id])).code).toBe(0);
  });
});

describe("ofs note", BESIDE, () => {
  const WORDS = "reran the Windows check by hand";

  it("records the words and the actor, for a task at a gate and one that ended", async () => {
    const s = await gated();
    const recorded = {
      kind: "note",
      text: WORDS,
      by: "human",
      channel: "cli",
      interactive: true,
      actor: alex,
    };
    expect((await s.run(["note", s.id, WORDS])).code).toBe(0);
    expect(await interventions(s)).toEqual([recorded]);
    expect((await s.run(["answer", s.gate, "approve"])).code).toBe(1);
    expect((await s.run(["note", s.id, WORDS])).code).toBe(0);
    expect(await interventions(s)).toEqual([recorded, recorded]);
    expect((await shown(s)).status).toBe("failed");
  });

  it("records each kind, and refuses a take without a branch, any other word and no words", async () => {
    const s = await gated();
    const kinds = ["push", "merge", "rerun", "config", "worktree", "note"];
    for (const kind of kinds)
      expect((await s.run(["note", s.id, WORDS, "--kind", kind])).code).toBe(0);
    expect((await interventions(s)).map((p) => p["kind"])).toEqual(kinds);

    const unknown = await s.run(["note", s.id, WORDS, "--kind", "rebase"]);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain(
      "the kinds are take, push, merge, rerun, config, worktree, note",
    );
    const take = await s.run(["note", s.id, WORDS, "--kind", "take"]);
    expect(take.code).toBe(2);
    expect(take.err).toContain("--kind take --branch <name>");
    const stray = await s.run(["note", s.id, WORDS, "--branch", "rescue/x"]);
    expect(stray.code).toBe(2);
    expect(stray.err).toContain("they need --kind take");
    for (const words of [["  "], []]) {
      const blank = await s.run(["note", s.id, ...words]);
      expect(blank.code).toBe(2);
      expect(blank.err).toContain("a note needs words");
    }
    expect(await interventions(s)).toHaveLength(kinds.length);
  });
});

/** A take and a note of words, for what holds of either. */
const commands = (id: string) => [
  ["note", id, "--kind", "take", "--branch", "rescue/x"],
  ["note", id, "looked at it"],
];

describe("who may record", BESIDE, () => {
  it("an agent in its own shell or in a turn of a task, recorded as an agent, and a script", async () => {
    const s = await gated();
    const agent = {
      by: "agent",
      actor: { kind: "agent", name: "agent", via: "cli" },
    };
    for (const args of commands(s.id)) {
      for (const env of [{ CLAUDECODE: "1" }, { OFS_AGENT_SESSION: "1" }]) {
        const done = await s.run(args, { env, interactive: false });
        expect(done.code, done.err).toBe(0);
      }
      expect((await s.run(args, { interactive: false })).code).toBe(0);
    }
    const script = { by: "human", interactive: false, actor: alex };
    expect(await interventions(s)).toMatchObject([
      agent,
      agent,
      script,
      agent,
      agent,
      script,
    ]);
  });

  it("a declared delegate, also inside a coding agent, whatever its rules cover", async () => {
    const s = await gated();
    for (const args of commands(s.id)) {
      const done = await s.run([...args, "--as", "foreman-bot"], {
        env: { CLAUDECODE: "1" },
        interactive: false,
      });
      expect(done.code, done.err).toBe(0);
    }
    const delegate = {
      by: "delegate",
      delegate: "foreman-bot",
      actor: { kind: "delegate", name: "foreman-bot", via: "cli" },
    };
    expect(await interventions(s)).toMatchObject([delegate, delegate]);
  });

  it("no delegate this machine does not declare, and none in a turn of a task", async () => {
    const s = await gated();
    for (const args of commands(s.id)) {
      const unknown = await s.run([...args, "--as", "nobody"]);
      expect(unknown.code).toBe(2);
      expect(unknown.err).toContain(
        'this machine declares no delegate "nobody"',
      );
      const worker = await s.run([...args, "--as", "foreman-bot"], {
        env: { OFS_AGENT_SESSION: "1" },
      });
      expect(worker.code).toBe(2);
      expect(worker.err).toContain("without --as it is recorded as an agent's");
    }
    expect(await interventions(s)).toEqual([]);
  });
});

describe("the readers of an intervention", BESIDE, () => {
  it("ofs show, ofs log, the MCP server and the control room's API give it", async () => {
    const s = await failed();
    const text = "finished there\nby hand";
    await s.run(["note", s.id, "--kind", "take", "--branch", "rescue/x", text]);
    await s.run([
      "note",
      s.id,
      "again",
      "--kind",
      "rerun",
      "--as",
      "foreman-bot",
    ]);
    const taken = `work taken to branch rescue/x at commit ${s.head.slice(0, 12)} in ${REPO}`;

    const show = (await s.run(["show", s.id])).out;
    expect(show).toContain("  done from outside the factory:\n");
    expect(show).toContain(
      ` alex (person) via cli: ${taken}: finished there\n      by hand\n`,
    );
    expect(show).toContain(
      " foreman-bot (delegate) via cli: a check run again on the forge: again\n",
    );
    const lines = [
      `from outside the factory by human via cli: ${taken}: "finished there by hand" [alex (person) via cli]`,
      'from outside the factory by foreman-bot (delegate) via cli: a check run again on the forge: "again"',
    ];
    const log = (await s.run(["log", s.id])).out;
    for (const line of lines) expect(log).toContain(line);

    const mcp = await connect({ home: s.home });
    try {
      const read = await mcp.call("get_task_log", { task: s.id });
      const { log: tail } = z.looseObject({ log: z.string() }).parse(read.json);
      for (const line of lines) expect(tail).toContain(line);
    } finally {
      await mcp.close();
    }

    const read = new ReadHome({ env: personEnv({ OFS_HOME: s.home }) });
    const server = await startAppServer({
      home: read,
      port: 0,
      webRoot: PAGE_ROOT,
    });
    try {
      const listed = await httpJson<EventsPageResponse>(
        server.port,
        `/api/task/${s.id}/events?limit=500`,
      );
      expect(
        listed.events.filter((e) => e.type === "task.intervened"),
      ).toMatchObject([
        { payload: { kind: "take", branch: "rescue/x", commit: s.head } },
        { payload: { kind: "rerun", delegate: "foreman-bot" } },
      ]);
    } finally {
      await server.close();
      read.close();
    }
  });

  it("ofs --help lists the command, and not its old spelling", async () => {
    const help = (await cli(["--help"], { home: temp("home") })).out;
    expect(help).not.toMatch(/^ +take /m);
    expect(help).toMatch(/^ +note /m);
  });
});
