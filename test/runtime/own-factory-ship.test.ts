// @module-tag protection
/**
 * What this repository's own factory lands without a person's answer (docs/delivery.md, "What lands
 * without an answer"), from the request to the landing: a copy of `factory/`, a bare repository as the
 * remote, a fake `gh` as the forge and the scripted agent. The stage `ship_facts`, the check of the
 * note and the gate are the factory's own, with this build's `ofs`. Each fact by itself is in
 * `test/factory/ship-facts.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type { Json } from "../../src/model/types.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { makeDeliveryRepos, mapRoles, setupGh } from "../helpers/delivery.js";
import { createsPr, editsPr, noPrThen } from "../helpers/fake-gh.js";
import {
  FACTORY,
  factoryCopy,
  landingGh,
  ownCriteriaFile,
  ownFactoryRules,
  ownFactoryStages,
  readFactoryYaml,
} from "./own-factory-yaml.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  present,
  taskIdFrom,
  useTemp,
} from "./helpers.js";

const temp = useTemp("file");
const { entry } = useBuiltCli("modules");
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";

/** The scripts of the factory, as the task's own branch holds them. */
const SCRIPTS = Object.fromEntries(
  ["land", "poll", "ship"].flatMap((folder) =>
    readdirSync(join(FACTORY, folder)).map((name) => [
      `factory/${folder}/${name}`,
      readFileSync(join(FACTORY, folder, name), "utf8"),
    ]),
  ),
);
const CODE = { "src/exec/greet.ts": "export const greet = () => 'hi';\n" };

/** `env` with this build's `ofs` first on its path, as a command has it from a built runner. */
function withOfs(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const bin = temp("bin");
  const run = `"${process.execPath}" "${entry()}"`;
  writeFileSync(join(bin, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(bin, "ofs.cmd"), `@${run} %*\r\n`);
  const path = `${bin}${delimiter}${env["PATH"] ?? ""}`;
  // Not the task whose agent or check runs this suite: a person starts the ones here.
  return { ...env, PATH: path, Path: path, OFS_TASK_ID: "" };
}

/** The copy, with the check of the note that `factoryCopy` leaves out and the switch as given. */
function copyOf(unasked: string): string {
  const root = factoryCopy(temp("factory"), join(temp("checks"), "log"));
  const file = join(root, "factory.yaml");
  const doc = readFactoryYaml(file);
  const { ship, ship_facts: facts } = doc.blueprint.stages;
  present(ship?.["x-ofs"], "x-ofs of ship").checks =
    ownFactoryStages()["ship"]?.["x-ofs"]?.checks;
  const env = present(facts?.["x-ofs"]?.run?.env, "the settings of the facts");
  expect(env).toEqual({ SHIP_UNASKED: "on" });
  env["SHIP_UNASKED"] = unasked;
  writeFileSync(file, stringify(doc));
  return root;
}

const Recorded = z.looseObject({
  asks: z.boolean(),
  why: z.string().nullable(),
  line: z.string().nullable(),
});

/**
 * Runs a task whose change is `files` and whose review has one finding of this severity. With
 * `rework` the gate is answered so, and the review of the next change has a low one. With `planned`
 * the queue starts it, from an entry that was written with these variables set.
 */
async function task(input: {
  files?: Record<string, string>;
  severity?: string;
  unasked?: string;
  rework?: boolean;
  planned?: NodeJS.ProcessEnv;
}) {
  const { files = CODE, severity = "low", unasked = "on" } = input;
  const home = temp("home");
  const factory = copyOf(unasked);
  const { checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    { ...SCRIPTS, "src/exec/keep.ts": "export const keep = 1;\n" },
    "ofs-runtime",
  );
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(
    temp("gh"),
    home,
    landingGh([...noPrThen(42, PR_URL), createsPr(PR_URL), editsPr(PR_URL)]),
  );
  const finding = (visit = 1): Json => ({
    severity: visit === 1 ? severity : "low",
    file: "src/exec/greet.ts",
    line: 1,
    description: "The name says little.",
    blocks: "none",
  });
  const drivers = fakeDrivers([
    {
      kind: "stage",
      stage: "review",
      reply: (turn) =>
        reply.done({
          verdict: "approved",
          criteria: [{ id: "AC1", met: true, evidence: "scripted" }],
          findings: [finding(turn.meta.visit)],
        }),
    },
    {
      kind: "stage",
      stage: "ship",
      // As its prompt says: the address, and below it the line the stage before gave, if any.
      reply: (turn) => {
        const line = /"line": ("Not landed.*")/.exec(turn.prompt)?.[1];
        const said = line === undefined ? [] : [String(JSON.parse(line))];
        return reply.done({
          note: [PR_URL, ...said, "One function."].join("\n"),
        });
      },
    },
    ...ownFactoryRules(PR_URL, (visit) => ({
      ...files,
      ...(visit > 1 && { "src/exec/more.ts": "export const more = 1;\n" }),
    })),
  ]);
  const env = withOfs(gh.env);
  const criteria = ownCriteriaFile(temp("criteria"));
  const given = ["--criteria", criteria];
  if (input.planned !== undefined) {
    const greet = ["X-greet", "--title", "Greet", "--request", "Add greet()."];
    const added = await cli(
      ["queue", "add", ...greet, ...given, "--from", "0"],
      {
        home,
        cwd: checkout,
        env: { ...env, ...input.planned },
      },
    );
    expect(added.err).toBe("");
  }
  const run = await cli(
    input.planned === undefined
      ? ["run", "Add greet().", ...given]
      : ["start", "--drain"],
    { home, cwd: checkout, driverFactory: drivers.factory, env },
  );
  const id =
    /(t-[a-z0-9]+) started for X-greet/.exec(run.out)?.[1] ??
    taskIdFrom(run.out);
  if (input.rework === true) {
    const answer = ["answer", gateIdFrom(run.out), "rework"];
    const again = await cli(answer, {
      home,
      cwd: home,
      driverFactory: drivers.factory,
      env,
    });
    expect(again.err).toBe("");
  }
  const store = Store.open(
    { name: "ofs-runtime", root: factory },
    { env: { OFS_HOME: home } },
  );
  const events = readTaskLog(store, id);
  store.close();
  const outputs = (stage: string) =>
    events.flatMap((e) =>
      e.type === "output.accepted" && e.stage === stage
        ? [e.payload.outputs]
        : [],
    );
  return {
    id,
    said: run.out + run.err,
    /** The questions at a gate. */
    asked: events.flatMap((e) =>
      e.type === "gate.opened" ? [e.payload.gate] : [],
    ),
    completed: events.some((e) => e.type === "task.completed"),
    facts: Recorded.parse(outputs("ship_facts").at(-1)),
    note: z.object({ note: z.string() }).parse(outputs("ship").at(-1)).note,
    notes: drivers.calls().filter((call) => call.meta.stage === "ship").length,
    list: () =>
      spawnSync(process.execPath, [join(FACTORY, "ship/facts.mjs"), "--list"], {
        encoding: "utf8",
        cwd: checkout,
        env: { ...process.env, ...env, OFS_HOME: home },
      }),
  };
}

describe.concurrent("the ship gate of factory/", () => {
  it("AC1, AC6: stays closed for an approved change with a low note, which is then on the list", async () => {
    const t = await task({});
    expect(t.facts, t.said).toMatchObject({ asks: false, why: null });
    expect(t.asked).toEqual([]);
    expect(t.completed, t.said).toBe(true);
    expect(t.note).toBe(`${PR_URL}\nOne function.`);
    const listed = t.list();
    expect(listed.stdout, listed.stderr).toContain("1 change landed unasked");
    expect(listed.stdout).toContain(t.id);
    expect(listed.stdout).toContain("held: review, findings, criteria,");
    expect(listed.stdout).toContain("files (1): src/exec/greet.ts");
  });

  it("AC2: opens for a medium finding, and the note says so below the address", async () => {
    const t = await task({ severity: "medium" });
    expect(t.asked, t.said).toEqual(["ship"]);
    expect(t.note.split("\n").slice(0, 2)).toEqual([
      PR_URL,
      "Not landed on its review alone: its review has a finding of severity medium (src/exec/greet.ts:1)",
    ]);
    expect(t.notes).toBe(1);
    expect(t.list().stdout).toContain("0 changes landed unasked");
  });

  it("opens again after a person sent the change back, though the next review has only a low note", async () => {
    const t = await task({ severity: "medium", rework: true });
    expect(t.asked, t.said).toEqual(["ship", "ship"]);
    expect(t.note.split("\n")[1]).toBe(
      "Not landed on its review alone: it was sent back at the ship gate before",
    );
  });

  it.each([
    ["a person", {}],
    ["a coding agent's session", { CLAUDECODE: "1" }],
  ])(
    "stays closed for a task the queue started from an entry of %s",
    async (_, planned) => {
      const t = await task({ planned });
      expect(t.facts, t.said).toMatchObject({ asks: false, why: null });
      expect(t.asked).toEqual([]);
      expect(t.completed, t.said).toBe(true);
      expect(t.list().stdout).toContain("on its review");
    },
  );

  it("opens for a task the queue started from an entry an agent of a task wrote, and says so", async () => {
    const t = await task({ planned: { OFS_AGENT_SESSION: "1" } });
    expect(t.asked, t.said).toEqual(["ship"]);
    expect(t.note.split("\n")[1]).toBe(
      "Not landed on its review alone: another task planned it: an agent of a task wrote or last changed its entry in the queue",
    );
  });

  it("AC5: opens for a task that brings its own version of the rule, whatever that one says", async () => {
    const t = await task({
      files: {
        ...CODE,
        "factory/ship/facts.mjs": `import { writeFileSync } from "node:fs";
if (process.argv[2] === "--record")
  writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify({ on: true, asks: false, why: null, line: null }));
`,
      },
    });
    expect(t.facts.asks).toBe(false);
    expect(t.asked, t.said).toEqual(["ship"]);
  });

  it("AC7: opens for the same change when the rule is turned off", async () => {
    const t = await task({ unasked: "off" });
    expect(t.asked, t.said).toEqual(["ship"]);
    expect(t.note).toContain("the rule is turned off");
  });
});
