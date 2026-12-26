/**
 * This repository's own factory after a landing that broke a budget (docs/guarantees.md, "This
 * repository's own factory"): the automation `after-landing` starts one task at `broken`, which
 * comes to `mended` after each visit of `implement` and then goes the way of every task. A task a
 * person starts comes to neither stage, and one told to start at `broken` fails there. The checker
 * and `ofs exec` are the real ones on a small repository, and in the first test `npm` is too; a fake
 * `gh` is the forge, and the test moves the clock.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { reply } from "../../src/exec/fake-agent.js";
import { readTaskLog } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import { BESIDE } from "../helpers/beside.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import {
  git,
  makeDeliveryRepos,
  mapRoles,
  setupGh,
} from "../helpers/delivery.js";
import { createsPr, editsPr, noPrThen } from "../helpers/fake-gh.js";
import {
  FACTORY,
  factoryCopy,
  ownCriteriaFile,
  ownFactoryRules,
} from "./own-factory-yaml.js";
import { cli, fakeDrivers, present, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp("file");
const built = useBuiltCli("quick");
const PR_URL = "https://github.com/gigabrain-os/ofs-runtime/pull/42";
const real = (name: string) =>
  JSON.stringify(new URL(`../../guarantees/${name}`, import.meta.url).href);

/** A package without a dependency, so that installing it asks no network. */
const packageOf = (name: string) => ({
  "package.json": JSON.stringify({
    name,
    version: "1.0.0",
    scripts: { build: "node -e 0" },
  }),
  "package-lock.json": JSON.stringify({
    name,
    version: "1.0.0",
    lockfileVersion: 3,
    packages: { "": { name, version: "1.0.0" } },
  }),
});
const app = packageOf("app");

const BUDGETS = stringify({
  version: 1,
  guarantees: [
    {
      id: "speed",
      says: "It answers at once.",
      kind: "budget",
      measure: { run: ["node", "measure.mjs"], unit: "ms" },
      max: 50,
    },
    // Broken whenever it is run: the daily run on the forge has these.
    {
      id: "load",
      says: "It stands the load.",
      kind: "stress",
      run: ["node", "-e", "process.exit(1)"],
      withinSeconds: 20,
    },
  ],
});
const SEED = {
  ...packageOf("root"),
  "app/package.json": app["package.json"],
  "app/package-lock.json": app["package-lock.json"],
  ".gitignore": "node_modules/\n",
  "src/exec/keep.ts": "export const keep = 1;\n",
  "guarantees/check.mjs": `import ${real("check.mjs")};\n`,
  "guarantees/format.mjs": `export * from ${real("format.mjs")};\n`,
  "factory/landed/broken.mjs": readFileSync(
    join(FACTORY, "landed/broken.mjs"),
    "utf8",
  ),
  "measure.mjs":
    'import { readFileSync } from "node:fs";\nconsole.log(readFileSync("speed", "utf8"));\n',
  speed: "41",
  "guarantees.yaml": BUDGETS,
};

/**
 * A folder with an `ofs` that is the built CLI, as the runtime puts one on a command's PATH. With
 * `installs` false it has an `npm` that does nothing as well: each commit that is measured is
 * installed twice first, which one test has the real `npm` do.
 */
function ofsFolder(installs: boolean): string {
  const dir = temp("bin");
  if (!installs)
    writeFileSync(join(dir, "npm"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const run = `"${process.execPath}" "${built.entry()}"`;
  writeFileSync(join(dir, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(dir, "ofs.cmd"), `@${run} %*\r\n`);
  return dir;
}

/** The turns of a task whose implementer leaves these files at each visit. */
const turns = (files: (visit: number) => Record<string, string>) =>
  fakeDrivers([
    {
      kind: "stage",
      stage: "early_checks",
      reply: reply.done({
        title: "Be quick again",
        summary: "Mends the budget.",
        approach: "A draft: the review has not ended.",
        keyFunctions: [],
      }),
    },
    ...ownFactoryRules(PR_URL, files),
  ]);

/**
 * A machine with the factory as it ships, `after-landing` switched on, and one task that a person
 * started and that ended: from it a look knows where the checkout is.
 */
async function machine({ installs }: { installs: boolean }) {
  const home = temp("home");
  // The early checks as the factory has them: with them the runtime looks for a review or a gate
  // between the stage a task starts at and the draft pull request.
  const factory = factoryCopy(
    temp("factory"),
    join(temp("checks"), "log"),
    "wait",
  );
  // The automation is off in its file (D-suite-time-6); here a person has switched it on.
  const file = join(factory, "automations/after-landing/automation.md");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace(/^enabled: false$/m, "enabled: true"),
  );
  const { checkout } = makeDeliveryRepos(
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
    ...noPrThen(42, PR_URL, true),
    createsPr(PR_URL),
    editsPr(PR_URL),
  ]);
  const env = {
    ...gh.env,
    PATH: `${ofsFolder(installs)}${delimiter}${gh.env["PATH"] ?? process.env["PATH"] ?? ""}`,
  };
  let now = Date.parse("2026-12-24T10:01:00Z");
  const ofs = async (args: string[], drivers = turns(() => ({}))) => {
    const ran = await cli(args, {
      home,
      cwd: checkout,
      env,
      driverFactory: drivers.factory,
      runtime: { now: () => now, pollMs: 1 },
    });
    return ran.out + ran.err;
  };
  const stored = <T>(read: (store: Store) => T): T => {
    const store = Store.open(
      { name: "ofs-runtime", root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return read(store);
    } finally {
      store.close();
    }
  };
  const criteria = ownCriteriaFile(temp("criteria"));
  const byPerson = taskIdFrom(
    await ofs(["run", "Add greet().", "--criteria", criteria]),
  );
  // The triggers are seen, and not due yet.
  await ofs(["start", "--drain"]);
  return {
    ofs,
    byPerson,
    push(files: Record<string, string>): string {
      for (const [name, text] of Object.entries(files))
        writeFileSync(join(checkout, name), text);
      git(checkout, "commit", "-q", "-am", "Change it");
      git(checkout, "push", "-q", "origin", "main");
      return git(checkout, "rev-parse", "main");
    },
    /** A runner started when the next poll is due, until its work is done: the poll's record. */
    async poll(drivers = turns(() => ({}))) {
      now += 60_000;
      const out = await ofs(["start", "--drain"], drivers);
      const poll = stored((store) => store.polls("after-landing")).at(-1);
      return present(poll, `a poll in:\n${out}`);
    },
    events: (id: string) => stored((store) => readTaskLog(store, id)),
    stages: (id: string) =>
      stored((store) => readTaskLog(store, id)).flatMap((e) =>
        e.type === "stage.started" ? [e.stage] : [],
      ),
    task: (id: string) =>
      stored((store) => store.listTasks()).find((task) => task.id === id),
  };
}

// `mended` and `early_started` name the shell `sh`, which Windows has not.
describe.skipIf(process.platform === "win32")(
  "factory/ after a landing",
  BESIDE,
  () => {
    it("starts one task for a broken budget, measures it after each visit, and no task of a person", async () => {
      const m = await machine({ installs: true });
      expect(m.task(m.byPerson)?.status).toBe("completed");
      expect(m.stages(m.byPerson)).toEqual([
        "implement",
        "early_checks",
        "review",
        "nothing_to_land",
      ]);

      const commit = m.push({ speed: "60" });
      // The first visit does not get it under the limit.
      const mender = turns((visit) => ({ speed: visit === 1 ? "55" : "42" }));
      const poll = await m.poll(mender);
      expect(poll, poll.output).toMatchObject({ result: "ok", items: 1 });
      expect(poll.started.map(({ key }) => key)).toEqual([`speed@${commit}`]);
      const id = poll.started[0]?.taskId ?? "";
      expect(m.events(id)[0]).toMatchObject({
        type: "task.created",
        payload: { ticket: "X-keep-speed" },
      });
      expect(m.stages(id)).toEqual([
        "broken",
        "implement",
        "mended",
        "implement",
        "mended",
        "early_checks",
        "early_started",
        "review",
        "early_result",
        "pages_changed",
        "deliver",
        "ship_note",
        "ship",
      ]);
      expect(m.task(id)?.status).toBe("waiting_gate");
      const found = m
        .events(id)
        .flatMap((e) => (e.type === "findings.recorded" ? [e.payload] : []));
      expect(found).toMatchObject([
        { findings: [{ id: "speed", status: "broken", measured: 55 }] },
        { findings: [{ id: "speed", status: "kept", measured: 42 }] },
      ]);

      // Nothing landed since: nothing is listed.
      expect(await m.poll()).toMatchObject({ result: "ok", items: 0 });
    });

    it("asks a person when main has no such budget to measure, and fails a task a person starts at broken", async () => {
      const m = await machine({ installs: false });
      expect(await m.poll()).toMatchObject({ result: "ok", items: 0 });
      const commit = m.push({ speed: "60" });
      // What landed on top cannot be read, so the breakage before it still stands.
      m.push({ "guarantees.yaml": "version: 7\n" });
      expect(await m.poll()).toMatchObject({ result: "failed", started: [] });
      const { started } = await m.poll();
      expect(started.map(({ key }) => key)).toEqual([`speed@${commit}`]);
      const id = started[0]?.taskId ?? "";
      expect(m.stages(id)).toEqual(["broken"]);
      expect(m.events(id)).toContainEqual(
        expect.objectContaining({
          type: "gate.opened",
          payload: expect.objectContaining({ gate: "gone" }),
        }),
      );

      const criteria = ownCriteriaFile(temp("criteria"));
      const mine = await m.ofs([
        "run",
        "Mend it.",
        "--stage",
        "broken",
        "--criteria",
        criteria,
      ]);
      expect(m.task(taskIdFrom(mine))?.status, mine).toBe("failed");
      expect(m.stages(taskIdFrom(mine))).toEqual(["broken"]);
    });
  },
);
