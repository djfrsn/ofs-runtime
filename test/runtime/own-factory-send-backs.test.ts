// @module-tag ordinary
/**
 * This repository's own factory after a landing sent a change back (docs/improve.md, "What the landing
 * sent back"), from the poll of the automation `send-backs` to the recorded findings: a copy of
 * `factory/` with a landing that fails once, a bare repository as the remote and the scripted agent.
 * What is copied from the logs is in `test/factory/send-backs.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { expect, it } from "vitest";
import { stringify } from "yaml";
import { itemsOf } from "../../factory/poll/send-backs.mjs";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { loadFactory } from "../../src/load/index.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  makeDeliveryRepos,
  mapRoles,
  refsOf,
  setupGh,
} from "../helpers/delivery.js";
import { createsPr, editsPr, noPrThen } from "../helpers/fake-gh.js";
import {
  FACTORY,
  factoryCopy,
  LANDING_SEED,
  ownCriteriaFile,
  ownFactoryRules,
  readFactoryYaml,
} from "./own-factory-yaml.js";
import { cli, fakeDrivers, present, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();
const { entry } = useBuiltCli("modules");
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const REASON =
  "the landing check failed twice on main at 0123456789ab with this change, and passes there without it. The end of the output: x recheck: run alone, these failed: test/far.test.ts";
const RAN = "npx vitest run test/near.test.ts";

const script = (path: string) => [
  `factory/${path}`,
  readFileSync(join(FACTORY, path), "utf8"),
];
const SEED = {
  ...LANDING_SEED,
  ...Object.fromEntries(
    ["poll/send-backs.mjs", "poll/findings.mjs"].map(script),
  ),
  "docs/a.md": "# A\n",
  "src/exec/keep.ts": "export const keep = 1;\n",
};

/** The factory with only this automation, and a landing that is broken the first time. */
function copy(): string {
  const root = factoryCopy(temp("factory"), join(temp("checks"), "log"));
  for (const other of ["issues", "self-healing", "small-findings"])
    rmSync(join(root, "automations", other), { recursive: true });
  const landing = join(root, "landing.mjs");
  const flag = join(temp("landing"), "tried");
  writeFileSync(
    landing,
    `import { existsSync, writeFileSync } from "node:fs";
     const tried = existsSync(${JSON.stringify(flag)});
     writeFileSync(${JSON.stringify(flag)}, "");
     writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(
       tried ? { result: "merged", commit: "${"d".repeat(40)}" } : { result: "broken", reason: ${JSON.stringify(REASON)} }));`,
  );
  const file = join(root, "factory.yaml");
  const doc = readFactoryYaml(file);
  const run = present(doc.blueprint.stages["land"]?.["x-ofs"]?.run, "land");
  run["command"] = `node "${landing.replaceAll("\\", "/")}"`;
  writeFileSync(file, stringify(doc));
  // The poll reads the machine's clock: what happens on the days of this test has waited long.
  const automation = join(root, "automations/send-backs/automation.md");
  writeFileSync(
    automation,
    readFileSync(automation, "utf8").replace(
      /--since \S+/,
      "--since 2026-01-01",
    ),
  );
  return root;
}

/** This build's `ofs` first on the path, as a command has it from a built runner. */
function withOfs(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const bin = temp("bin");
  const run = `"${process.execPath}" "${entry()}"`;
  writeFileSync(join(bin, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(bin, "ofs.cmd"), `@${run} %*\r\n`);
  const path = `${bin}${delimiter}${env["PATH"] ?? ""}`;
  return { ...env, PATH: path, Path: path };
}

const FOUND = {
  cause: "far-test",
  earlier: "The checkpoint could run test/far.test.ts.",
  belongs: "checkpoint",
};

/** The turns: the implementer runs a test, and the cheap worker changes a file, then forgets the item, then answers. */
const RULES: FakeRule[] = [
  {
    kind: "stage",
    stage: "implement",
    reply: (turn) =>
      reply.done(
        { summary: "changed it" },
        {
          files: { "docs/a.md": `# A ${turn.meta.visit}\n` },
          asks: [{ kind: "execute", command: RAN }],
        },
      ),
  },
  {
    kind: "stage",
    stage: "send_backs",
    reply: (turn) => {
      const right = [{ id: idIn(drivers.calls()), ...FOUND }];
      if (turn.meta.attempt === 1)
        return reply.done(
          { findings: right },
          { files: { "docs/a.md": "not allowed\n" } },
        );
      return reply.done({ findings: turn.meta.attempt === 2 ? [] : right });
    },
  },
  ...ownFactoryRules(PR_URL, () => ({})),
];
const drivers = fakeDrivers(RULES);

/** The item's id, from the first prompt of the stage: the second only says what was wrong. */
const idIn = (calls: ReturnType<typeof drivers.calls>) =>
  present(
    calls
      .filter(({ meta }) => meta.stage === "send_backs")
      .flatMap(({ prompt }) => itemsOf(prompt))[0],
    "an item in the prompt",
  ).id;

it("AC1, AC3, AC4, AC6: records one finding for a change the landing sent back, once, and starts and changes nothing", async () => {
  const home = temp("home");
  const factory = copy();
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    SEED,
    "ofs-runtime",
  );
  mapRoles(home, ["reporter"]);
  const registered = await cli(
    ["register", factory, "--checkout", `gigabrain-os/ofs-runtime=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const gh = setupGh(temp("gh"), home, [
    ...noPrThen(42, PR_URL),
    createsPr(PR_URL),
    editsPr(PR_URL),
  ]);
  let now = Date.parse("2026-01-05T10:00:00Z");
  const env = withOfs(gh.env);
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env,
    runtime: { now: () => now, pollMs: 1 },
  };
  /** The runner works until nothing is due any more; each call is an hour later. */
  const go = async () => {
    const ran = await cli(["start", "--drain"], opts);
    now += 3_600_000;
    return ran.out + ran.err;
  };
  await go();
  const run = await cli(
    ["run", "Change A.", "--criteria", ownCriteriaFile(temp("criteria"))],
    opts,
  );
  const change = taskIdFrom(run.out);
  const refs = refsOf(remote);
  const said = await go();

  const read = () => {
    const store = Store.open(
      { name: "ofs-runtime", root: factory },
      { env: { OFS_HOME: home } },
    );
    const tasks = store.listTasks();
    const logs = new Map(tasks.map(({ id }) => [id, readTaskLog(store, id)]));
    store.close();
    return { tasks, logs };
  };
  const { tasks, logs } = read();
  const batch = present(
    tasks.find(({ trigger }) => trigger?.automation === "send-backs"),
    `the task of the batch in:\n${run.out}${said}`,
  );
  const log = present(logs.get(batch.id), "its log");
  expect(batch.status, JSON.stringify(log.slice(-30))).toBe("completed");
  expect(batch.trigger).toMatchObject({ loop: "self-improvement" });
  expect(
    log.flatMap((e) => (e.type === "stage.started" ? [e.stage] : [])),
  ).toEqual(["send_backs", "send_backs_record"]);
  const recorded = log.findLast((e) => e.type === "output.accepted");
  expect(recorded?.payload).toMatchObject({
    outputs: {
      findings: [
        {
          caught: "landing",
          task: change,
          failed: ["test/far.test.ts"],
          ran: [RAN],
          round: { until: "delivery" },
          ...FOUND,
        },
      ],
    },
  });
  // It changed no file: what its turn wrote was put back, and nothing was committed or pushed.
  const types = log.map(({ type }) => type);
  expect(types).toContain("turn.changes_undone");
  expect(types).not.toContain("workspace.committed");
  expect(
    log.flatMap((e) => (e.type === "check.ran" ? [e.payload.passed] : [])),
  ).toEqual([false, true]);
  expect(refsOf(remote)).toEqual(refs);

  // Later looks find nothing new, and nothing starts from the finding.
  await go();
  await go();
  expect(read().tasks).toHaveLength(2);

  const listed = spawnSync(
    process.execPath,
    [
      join(FACTORY, "poll/send-backs.mjs"),
      "--list",
      "--json",
      "--days",
      "9999",
    ],
    {
      cwd: factory,
      env: { ...env, OFS_HOME: home },
      encoding: "utf8",
    },
  );
  expect(listed.stderr).toBe("");
  expect(JSON.parse(listed.stdout)).toMatchObject({
    total: 1,
    causes: [{ cause: "far-test", count: 1, findings: [{ task: change }] }],
  });
}, 180_000);

it("AC7: is a self-improvement loop that is on, and its file says how to turn it off", async () => {
  const { loaded } = await loadFactory(FACTORY);
  expect(loaded?.automations["send-backs"]?.data).toMatchObject({
    enabled: true,
    stage: "send_backs",
    "x-ofs": { loop: "self-improvement", poll: { maxItems: 1, maxOpen: 1 } },
  });
  const file = join(FACTORY, "automations/send-backs/automation.md");
  expect(readFileSync(file, "utf8")).toContain(
    "To turn it off, write `enabled: false`",
  );
});
