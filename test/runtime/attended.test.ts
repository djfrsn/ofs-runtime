/**
 * An agent for attended work only (docs/execution.md): on a task that an automation or another
 * task started it is passed over for the next agent its role names, and a task with no such agent
 * waits with what is missing. The agents are scripted, and the clock is the test's own.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { FakeRule } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { updateConfig, type MachineConfig } from "../../src/registry/config.js";
import { registerFactory } from "../../src/registry/registry.js";
import { homeEnv } from "../mcp/helpers.js";
import {
  cli,
  fakeDrivers,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
} from "./helpers.js";

const temp = useTemp();

const HOUR = 3_600_000;
const NAME = "attended-factory";
const GEMINI = { adapter: "antigravity", model: "gemini-4-hydrogen" };
const CODEX = { adapter: "codex", model: "gpt-5.6-luna" };

const TITLE_RULE: FakeRule = {
  kind: "title",
  reply: { result: { title: "Tidy the shelves of the shop" } },
};

type Edit = Parameters<typeof updateConfig>[1];

const foremanOn =
  (foreman: NonNullable<MachineConfig["roles"]>[string]): Edit =>
  (config) => {
    config.roles = { foreman };
  };

const automation = (stage: string, enabled = true) =>
  `---\nenabled: ${enabled}\ntriggers:\n  - provider: schedule\n    event: cron_fired\n    schedule:\n      cron: "0 * * * *"\nstage: ${stage}\n---\nTidy the shelves.\n`;

interface Machine {
  config: Edit;
  /** Where the automation `nightly` starts its tasks. */
  stage?: string;
  enabled?: boolean;
  titles?: boolean;
  env?: NodeJS.ProcessEnv;
  /** The text of `$OFS_HOME/.env`. */
  dotenv?: string;
}

/** A registered factory whose foreman has a role, with an hourly automation its runner has seen. */
async function setup({
  config,
  stage = "report",
  enabled,
  titles = false,
  env = {},
  dotenv = "",
}: Machine) {
  const home = temp("home");
  writeFileSync(join(home, ".env"), dotenv);
  const dir = writeFactory(temp("factory"), { name: NAME, repositories: [] });
  writeFileSync(
    join(dir, "workers", "foreman", "worker.md"),
    "---\nworkerRole: foreman\nx-role: foreman\n---\nYou run the factory.\n",
  );
  const folder = join(dir, "automations", "nightly");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "automation.md"), automation(stage, enabled));
  const edit = (change: Edit) => updateConfig(homeEnv(home), change);
  edit(config);
  await registerFactory(dir, { env: homeEnv(home) });
  const drivers = fakeDrivers(sampleRules([TITLE_RULE]));
  let now = Date.parse("2026-03-04T10:00:30Z");
  const ofs = (args: string[], more: NodeJS.ProcessEnv = {}) =>
    cli(args, {
      home,
      cwd: dir,
      driverFactory: drivers.factory,
      runtime: { now: () => now, pollMs: 1, titles },
      // The keys of the shell the tests run in decide nothing.
      env: {
        GEMINI_API_KEY: undefined,
        GOOGLE_API_KEY: undefined,
        ...env,
        ...more,
      },
    });
  const ok = async (args: string[], more?: NodeJS.ProcessEnv) => {
    const run = await ofs(args, more);
    expect(run.code, run.out + run.err).toBe(0);
    return run.out;
  };
  const runner = () => ok(["start", "--drain"]);
  const read = <T>(fn: (store: Store) => T): T => {
    const store = Store.open(
      { name: NAME, root: dir },
      { env: { OFS_HOME: home } },
    );
    try {
      return fn(store);
    } finally {
      store.close();
    }
  };
  await runner();
  return {
    dir,
    ofs,
    ok,
    edit,
    runner,
    read,
    /** The task the schedule starts at the next full hour, run as far as it goes. */
    scheduled: async () => {
      now += HOUR;
      const out = await runner();
      const task = present(read((s) => s.listTasks()).at(-1), "a task");
      return { id: task.id, out };
    },
    /** `kind of the turn: agent / model` of every turn asked for. */
    turns: () =>
      drivers
        .calls()
        .map(
          ({ kind, meta, worker: { harness } }) =>
            `${meta.stage ?? kind}: ${harness.type} / ${harness.model}`,
        ),
    passedOver: (id: string) =>
      read((s) => s.eventsOf(id, ["agent.passed_over"])).map(
        ({ payload }) => payload,
      ),
    status: (id: string) => read((s) => s.getTask(id)?.status),
  };
}

const ON_GEMINI = "report: antigravity / gemini-4-hydrogen";
const ON_CODEX = "report: codex / gpt-5.6-luna";
const WHY =
  "antigravity may only work where a person asked for the work, and automation nightly started this task";

describe("a role on an agent for attended work, with a candidate", () => {
  const config = foremanOn({ ...GEMINI, candidates: [CODEX] });

  it("runs on it for a person's task, and on the candidate for a schedule's, and the log says why (AC1)", async () => {
    const t = await setup({ config });
    const id = taskIdFrom(await t.ok(["run", "Tidy up.", "--stage", "report"]));
    expect(t.turns()).toEqual([ON_GEMINI]);
    expect(t.passedOver(id)).toEqual([]);

    const nightly = await t.scheduled();
    expect(t.turns()).toEqual([ON_GEMINI, ON_CODEX]);
    expect(t.status(nightly.id)).toBe("completed");
    expect(t.passedOver(nightly.id)).toEqual([
      {
        role: "foreman",
        passed: [{ harness: "antigravity", model: "gemini-4-hydrogen" }],
        takes: { harness: "codex", model: "gpt-5.6-luna" },
        reason: WHY,
      },
    ]);
    expect(await t.ok(["log", nightly.id])).toContain(
      `worker foreman runs on codex (gpt-5.6-luna), passed over antigravity (gemini-4-hydrogen): ${WHY}`,
    );
  });

  it("tries the candidates in their order and names each one it passed over", async () => {
    const other = { adapter: "antigravity", model: "gemini-4-carbon" };
    const t = await setup({
      config: foremanOn({
        ...GEMINI,
        candidates: [other, CODEX, { adapter: "claude-code", model: "haiku" }],
      }),
    });
    const { id } = await t.scheduled();
    expect(t.turns()).toEqual([ON_CODEX]);
    expect(t.passedOver(id)).toMatchObject([
      {
        passed: [
          { model: "gemini-4-hydrogen" },
          { harness: "antigravity", model: "gemini-4-carbon" },
        ],
      },
    ]);
  });

  it("does not run on it for a task that another task's agent started, and does for a person's agent", async () => {
    const t = await setup({ config });
    const start = async (marker: NodeJS.ProcessEnv) =>
      taskIdFrom(
        await t.ok(["run", "Follow up.", "--stage", "report", "--detach"], {
          ...marker,
        }),
      );
    const followUp = await start({ OFS_AGENT_SESSION: "1" });
    await t.runner();
    expect(t.turns()).toEqual([ON_CODEX]);
    expect(t.passedOver(followUp)).toMatchObject([
      { reason: expect.stringContaining("another task started this task") },
    ]);
    await start({ CLAUDECODE: "1" });
    await t.runner();
    expect(t.turns()).toEqual([ON_CODEX, ON_GEMINI]);
  });

  it.each([
    ["runs on it again once a person", [], ON_GEMINI],
    ["still passes it over when a delegate", ["--as", "night-bot"], ON_CODEX],
  ])("%s approved the task at a gate", async (_, as, turn) => {
    const t = await setup({ config, stage: "implement" });
    const { id } = await t.scheduled();
    expect(t.status(id)).toBe("waiting_gate");
    const [open] = t.read((s) => s.listGates({ taskId: id, status: "open" }));
    const gate = present(open, "a gate");
    t.edit((machine) => {
      machine.delegates = {
        "night-bot": { gates: [{ factory: NAME, gate: gate.gate }] },
      };
    });
    await t.ok(["answer", gate.id, "approve", "--no-run", ...as]);
    await t.runner();
    expect(t.status(id)).toBe("completed");
    expect(t.turns().at(-1)).toBe(turn);
  });

  it.each([
    ["a person's agent", "CLAUDECODE", "antigravity"],
    ["another task's agent", "OFS_AGENT_SESSION", "codex"],
  ])("titles the task of %s with an agent that may", async (_, by, agent) => {
    const t = await setup({
      config: (machine) => {
        config(machine);
        machine.defaultHarness = "antigravity";
      },
      titles: true,
    });
    // It stays open, at its gate or held for its implementer, so its title is waited for.
    await t.ok(["run", "Follow up.", "--detach"], { [by]: "1" });
    await t.runner();
    const agents = t.turns().map((turn) => turn.replace(/ \/ .*/, ""));
    expect(agents.filter((turn) => turn.startsWith("title"))).toEqual([
      `title: ${agent}`,
    ]);
  });
});

describe("a role on an agent for attended work, with no candidate", () => {
  const config = foremanOn(GEMINI);

  it("runs no turn of a schedule's task, and the task says what is missing (AC2)", async () => {
    const t = await setup({ config });
    const { id, out } = await t.scheduled();
    expect(t.turns()).toEqual([]);
    const shown = await t.ok(["show", id]);
    for (const text of [out, shown])
      for (const part of [WHY, "candidates", "roles.foreman", "config.yaml"])
        expect(text).toContain(part);
    expect(t.status(id)).not.toBe("failed");

    // Looked at again it is the same, and is not said again in the log.
    await t.runner();
    expect(t.turns()).toEqual([]);
    expect(t.passedOver(id)).toHaveLength(1);
  });

  it("goes on by itself once the config names a candidate", async () => {
    const t = await setup({ config });
    const { id } = await t.scheduled();
    t.edit(foremanOn({ ...GEMINI, candidates: [CODEX] }));
    await t.runner();
    expect(t.turns()).toEqual([ON_CODEX]);
    expect(t.status(id)).toBe("completed");
    expect(await t.ok(["show", id])).not.toContain("no agent is named");
  });

  it.each([
    [true, 1],
    [false, 0],
  ])(
    "is warned of by doctor and validate before any task, with the automation on: %s (AC3)",
    async (enabled, count) => {
      const t = await setup({ config, enabled });
      const doctor = await t.ofs(["doctor", "--no-sessions"]);
      const validate = await t.ofs(["validate", t.dir]);
      for (const { out, err } of [doctor, validate]) {
        const lines = (out + err)
          .split("\n")
          .filter((line) => line.includes("harness/attended-only"));
        expect(lines, out + err).toHaveLength(count);
        for (const line of lines) expect(line).toContain("nightly");
      }
      expect(validate.code).toBe(0);
      expect(t.read((s) => s.listTasks())).toEqual([]);
    },
  );
});

describe("a machine where nothing limits the agent", () => {
  it("runs a schedule's task on Antigravity when it keeps a Gemini key and has one (AC4)", async () => {
    const config: Edit = (machine) => {
      foremanOn({ ...GEMINI, candidates: [CODEX] })(machine);
      machine.adapters = { antigravity: { stripEnv: false } };
    };
    const keyed = await setup({ config, env: { GEMINI_API_KEY: "test-key" } });
    const { id } = await keyed.scheduled();
    expect(keyed.turns()).toEqual([ON_GEMINI]);
    expect(keyed.passedOver(id)).toEqual([]);

    // A key in the file of the home is kept without `stripEnv`.
    const inFile = await setup({
      config: foremanOn({ ...GEMINI, candidates: [CODEX] }),
      dotenv: "GEMINI_API_KEY=test-key\n",
    });
    await inFile.scheduled();
    expect(inFile.turns()).toEqual([ON_GEMINI]);

    // The key is kept, but none is set.
    const unset = await setup({ config });
    await unset.scheduled();
    expect(unset.turns()).toEqual([ON_CODEX]);
  });

  it("runs every task on its one agent, and logs nothing of it (AC5)", async () => {
    const sonnet = { adapter: "claude-code", model: "sonnet" };
    const t = await setup({ config: foremanOn(sonnet) });
    await t.ok(["run", "Tidy up.", "--stage", "report"]);
    const { id } = await t.scheduled();
    const turn = "report: claude-code / sonnet";
    expect(t.turns()).toEqual([turn, turn]);
    expect(t.passedOver(id)).toEqual([]);
    const { out } = await t.ofs(["doctor", "--no-sessions"]);
    expect(out).not.toContain("attended-only");
  });

  it("does not use a worker's candidates for a task that needs none passed over", async () => {
    const t = await setup({
      config: foremanOn({
        adapter: "claude-code",
        model: "sonnet",
        candidates: [CODEX],
      }),
    });
    await t.scheduled();
    expect(t.turns()).toEqual(["report: claude-code / sonnet"]);
  });
});

describe("a retry", () => {
  it("does not make a schedule's task attended", async () => {
    const t = await setup({ config: foremanOn(GEMINI) });
    const { id } = await t.scheduled();
    await t.ok(["cancel", id]);
    await t.ofs(["retry", id]);
    expect(t.turns()).toEqual([]);
    expect(t.status(id)).not.toBe("completed");
  });
});
