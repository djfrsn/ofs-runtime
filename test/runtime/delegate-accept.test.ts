// @module-tag protection
/**
 * A delegate accepts a change of a factory's files (`ofs accept <task> --as <delegate>`,
 * docs/cli.md), and what `ofs accept` says first about files this build does not validate.
 *
 * The delegate acts from a shell that carries a coding agent's marker and no terminal, which is
 * where this is used; the same shell without `--as` is refused as before.
 */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readConfig, updateConfig } from "../../src/registry/config.js";
import type { DelegateMapping } from "../../src/registry/delegates.js";
import { registerFactory } from "../../src/registry/registry.js";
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
  saysOf,
} from "./helpers.js";

const temp = useTemp();

/** An agent's shell: a coding agent's marker set, and no terminal. */
const AGENT_SHELL = { env: { CLAUDECODE: "1" }, interactive: false };
const NAME = "changed-factory";
/** What every refusal of a person's command says, with or without `--as`. */
const TODAY = [
  "refusing to accept a factory change: this command runs inside a coding agent (CLAUDECODE is set)",
  "run the command in your own terminal.",
];

interface Older {
  taskId: string;
  factoryId: string;
  file: string;
  run: (
    args: string[],
    options?: { env?: NodeJS.ProcessEnv; interactive?: boolean },
  ) => Promise<CliRun>;
  declare: (delegates: Record<string, DelegateMapping>) => void;
}

/** A task on older files: the prompt of its next stage changed while it waited at its gate, now answered. */
async function older(): Promise<Older> {
  const home = temp("accept-home");
  const env = personEnv({ OFS_HOME: home });
  const dir = writeFactory(temp("accept"), { name: NAME, repositories: [] });
  const { factory } = await registerFactory(dir, { env });
  const drivers = fakeDrivers();
  const run: Older["run"] = (args, options = {}) =>
    cli(args, { home, cwd: home, driverFactory: drivers.factory, ...options });
  const started = await run(["run", "make a change", "--factory", NAME]);
  expect(started.code, started.err).toBe(0);
  const file = join(dir, "factory.yaml");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace("Report what was done.", "Report."),
  );
  const gate = gateIdFrom(started.out);
  const answered = await run(["answer", gate, "approve", "--no-run"]);
  expect(answered.code, answered.err).toBe(0);
  return {
    taskId: taskIdFrom(started.out),
    factoryId: factory.id,
    file,
    run,
    declare: (delegates) =>
      updateConfig(env, (config) => {
        config.delegates = delegates;
      }),
  };
}

const Logged = z.looseObject({ type: z.string(), payload: z.looseObject({}) });

async function acceptances(h: Older) {
  const log = await h.run(["log", h.taskId, "--json"]);
  return log.out
    .trim()
    .split("\n")
    .map((line) => parseJson(Logged, line))
    .filter((e) => e.type === "factory.accepted")
    .map((e) => e.payload);
}

const acceptAs = (h: Older, delegate = "foreman-bot") =>
  h.run(["accept", h.taskId, "--as", delegate], AGENT_SHELL);

describe("ofs accept --as", () => {
  it.each(["name", "id"])(
    "continues the task inside a coding agent, for a factory declared by its %s",
    async (by) => {
      const h = await older();
      const factory = by === "id" ? h.factoryId : NAME;
      h.declare({ "foreman-bot": { accept: [{ factory }] } });

      const accepted = await acceptAs(h);
      expect(accepted.code, accepted.err).toBe(0);
      expect(accepted.out).toContain("accepted by foreman-bot (delegate)");
      expect(accepted.out).toMatch(saysOf(h.taskId, "completed"));
      expect(await acceptances(h)).toMatchObject([
        {
          by: "delegate",
          delegate: "foreman-bot",
          rule: { factory },
          channel: "cli",
          interactive: false,
          actor: { kind: "delegate", name: "foreman-bot", via: "cli" },
        },
      ]);
      expect((await h.run(["log", h.taskId])).out).toContain(
        "accepted by foreman-bot (delegate) via cli",
      );

      // A second time there is nothing left to accept, and nothing more is recorded.
      expect((await acceptAs(h)).code).toBe(2);
      expect(await acceptances(h)).toHaveLength(1);
    },
  );

  it("is refused without a delegate, for another factory and under another name", async () => {
    const h = await older();
    const refused = async (missing: string, delegate?: string) => {
      const run = await acceptAs(h, delegate);
      expect(run.code).toBe(2);
      for (const words of [...TODAY, missing]) expect(run.err).toContain(words);
    };
    await refused('this machine declares no delegate "foreman-bot"');

    const none = `delegate "foreman-bot" has no \`accept\` entry for factory ${NAME}`;
    // A delegate for this factory's gates only, as every config before `accept` declares it.
    h.declare({ "foreman-bot": { gates: [{ factory: NAME, gate: "ship" }] } });
    await refused(none);
    h.declare({ "foreman-bot": { accept: [{ factory: "other-factory" }] } });
    await refused(none);
    h.declare({ "foreman-bot": { accept: [{ factory: NAME }] } });
    await refused('this machine declares no delegate "other-bot"', "other-bot");
    expect(await acceptances(h)).toEqual([]);
  });

  it("is refused for a worker of a task, and with --all", async () => {
    const h = await older();
    h.declare({ "foreman-bot": { accept: [{ factory: NAME }] } });
    const worker = await h.run(["accept", h.taskId, "--as", "foreman-bot"], {
      env: { OFS_AGENT_SESSION: "t-other:implementer" },
    });
    expect(worker.code).toBe(2);
    expect(worker.err).toContain("runs inside an agent session");
    const all = await h.run(
      ["accept", "--all", "--factory", NAME, "--as", "foreman-bot"],
      AGENT_SHELL,
    );
    expect(all.code).toBe(2);
    expect(all.err).toContain("takes --as only with a task");
    expect(await acceptances(h)).toEqual([]);
  });

  it("changes nothing without --as: a person accepts, a coding agent does not", async () => {
    const h = await older();
    h.declare({ "foreman-bot": { accept: [{ factory: NAME }] } });
    const agent = await h.run(["accept", h.taskId], AGENT_SHELL);
    expect(agent.code).toBe(2);
    for (const words of TODAY) expect(agent.err).toContain(words);
    expect(agent.err).not.toContain("delegate");

    const person = await h.run(["accept", h.taskId]);
    expect(person.code, person.err).toBe(0);
    const [event, ...more] = await acceptances(h);
    expect(more).toEqual([]);
    expect(event).toMatchObject({ by: "human", interactive: true });
    expect(event).not.toHaveProperty("delegate");
    expect(event).not.toHaveProperty("rule");
  });
});

describe("the machine config's delegates", () => {
  const read = (yaml: string) => {
    const home = temp("accept-config");
    writeFileSync(join(home, "config.yaml"), yaml);
    return readConfig(personEnv({ OFS_HOME: home })).delegates;
  };

  it("written before `accept` existed load, and accept nothing", () => {
    const delegates = read(
      "delegates:\n  foreman-bot:\n    gates:\n      - { factory: web, gate: ship }\n",
    );
    expect(delegates).toEqual({
      "foreman-bot": { gates: [{ factory: "web", gate: "ship" }] },
    });
    expect(read("factories: []\n")).toBeUndefined();
  });

  it("are refused with `*` for a factory to accept in, and with nothing declared", () => {
    expect(() =>
      read('delegates: { bot: { accept: [{ factory: "*" }] } }\n'),
    ).toThrow(/must name one factory by id or name, not \*/);
    expect(() => read("delegates: { bot: {} }\n")).toThrow(
      /needs at least one of gates, accept and commands/,
    );
  });
});

describe("ofs accept on files this build does not validate", () => {
  const Package = z.object({ version: z.string() });

  it.each([["one task"], ["--all"]])(
    "names the installed version before the findings (%s)",
    async (what) => {
      const h = await older();
      // A setting this build does not know, as an older install finds one of a newer version.
      appendFileSync(h.file, "x-ofs:\n  settingOfALaterVersion: true\n");
      const refused = await h.run(
        what === "--all"
          ? ["accept", "--all", "--factory", NAME]
          : ["accept", h.taskId],
      );
      const { version } = parseJson(
        Package,
        readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
      );
      expect(refused.code).toBe(2);
      const [first, ...findings] = refused.err.trimEnd().split("\n");
      expect(first).toBe(
        `error: factory ${NAME} (${h.factoryId}) is not valid under the installed ofs ${version}; its files may use settings newer than this version`,
      );
      expect(findings.join("\n")).toContain("settingOfALaterVersion");
      expect(await acceptances(h)).toEqual([]);
    },
  );
});
