/**
 * The automation `after-landing` of `examples/guarantees/factory` end to end, with the scripted
 * agent, the real checker and a clock the test moves: a change that lands and breaks a guarantee
 * starts one task, once, and any other starts none (docs/guarantees.md, "After a landing"). A
 * local bare repository is the remote. The automation's command asks the built `ofs`, as it does
 * on a machine.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import type { PollRecord } from "../../src/exec/poll-types.js";
import { Store } from "../../src/exec/store.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { git, makeDeliveryRepos } from "../helpers/delivery.js";
import { pushAgain, refOf } from "../helpers/repo-again.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  present,
  taskIdFrom,
  useTemp,
} from "./helpers.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const built = useBuiltCli("quick");
const EXAMPLE = fileURLToPath(
  new URL("../../examples/guarantees/factory", import.meta.url),
);
const CHECK = new URL("../../guarantees/check.mjs", import.meta.url).href;

const number = (file: string) => ({
  run: ["node", "measure.mjs", file],
  unit: "ms",
});
const APPLICATION = {
  // The application's copy of the checker, which needs the `yaml` package of this repository.
  "guarantees/check.mjs": `import ${JSON.stringify(CHECK)};\n`,
  "measure.mjs":
    'import { readFileSync } from "node:fs";\nconsole.log(readFileSync(process.argv[2], "utf8"));\n',
  "package.json": '{ "name": "app", "version": "1.0.0" }\n',
  speed: "41",
  drift: "100",
  size: "10",
  "guarantees.yaml": stringify({
    version: 1,
    guarantees: [
      {
        id: "speed",
        says: "It answers at once.",
        kind: "budget",
        measure: number("speed"),
        max: 50,
      },
      {
        id: "drift",
        says: "It gets no slower from change to change.",
        kind: "ratchet",
        direction: "lower",
        pin: "base",
        tolerance: "5%",
        measure: number("drift"),
      },
      {
        id: "size",
        says: "It gets no larger.",
        kind: "ratchet",
        direction: "lower",
        pin: 10,
        measure: number("size"),
      },
    ],
  }),
};

/**
 * With this file the look installs the application in each worktree before it measures. One test
 * has it, for its first task: `npm ci` is most of a look's time. It names no package, so that it asks no network.
 */
const LOCKED = {
  "package-lock.json":
    '{ "name": "app", "version": "1.0.0", "lockfileVersion": 3, "packages": { "": { "name": "app", "version": "1.0.0" } } }\n',
};

/** An agent that leaves these files at every visit of `implement`. */
const agent = (files: Record<string, string>) => {
  const rules: FakeRule[] = [
    {
      kind: "stage",
      stage: "implement",
      reply: reply.done({ summary: "changed it" }, { files }),
    },
    { kind: "stage", stage: "report", reply: reply.done({ report: "done" }) },
  ];
  return fakeDrivers(rules);
};

/** A folder with an `ofs` that is the built CLI, as the runtime puts one on a command's PATH. */
function ofsFolder(): string {
  const dir = temp("bin");
  const run = `"${process.execPath}" "${built.entry()}"`;
  writeFileSync(join(dir, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(dir, "ofs.cmd"), `@${run} %*\r\n`);
  return dir;
}

const Shown = z.object({
  request: z.string(),
  status: z.string(),
  visits: z.record(z.string(), z.number()),
  repositories: z.array(z.object({ branch: z.string() })),
});

/** A machine with the example registered, whose first task has landed a change by `files`. */
async function landed(
  files: Record<string, string>,
  application: Record<string, string> = APPLICATION,
) {
  const home = temp("home");
  const factory = join(temp("factory"), "guarantee-factory");
  cpSync(EXAMPLE, factory, { recursive: true });
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("app"),
    application,
  );
  const env = {
    PATH: `${ofsFolder()}${delimiter}${process.env["PATH"] ?? ""}`,
  };
  const ofs = async (args: string[], drivers = agent({})) => {
    const ran = await cli(args, {
      home,
      cwd: checkout,
      env,
      driverFactory: drivers.factory,
      runtime: { now: () => now, pollMs: 1 },
    });
    expect(ran.code, ran.out + ran.err).not.toBe(2);
    return ran.out + ran.err;
  };
  const stored = <T>(read: (store: Store) => T): T => {
    const store = Store.open(
      { name: "guarantee-factory", root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return read(store);
    } finally {
      store.close();
    }
  };
  const show = async (id: string) =>
    parseJson(Shown, await ofs(["show", id, "--json"]));
  let now = Date.parse("2026-03-04T10:00:30Z");
  await ofs([
    "register",
    factory,
    "--checkout",
    `example/demo-app=${checkout}`,
  ]);
  // The trigger is seen, and not due yet.
  await ofs(["start", "--drain"]);

  const author = agent(files);
  const ran = await ofs(["run", "Change the numbers."], author);
  const task = taskIdFrom(ran);
  // A guarantee that stays broken is a person's to decide: they let the change go on.
  const asked = /ofs answer g-/.test(ran);
  if (asked) await ofs(["answer", gateIdFrom(ran), "accept"], author);
  const [repository] = (await show(task)).repositories;
  const message = ["-m", "Take the change in"];
  const branch = present(repository, "its branch").branch;
  git(checkout, "merge", "-q", "--no-ff", ...message, branch);
  pushAgain(remote, checkout);
  return {
    home,
    factory,
    checkout,
    env,
    asked,
    task,
    show,
    commit: () => refOf(checkout, "refs/heads/main"),
    /** A person's commit on the target branch. */
    push(name: string, text: string): string {
      writeFileSync(join(checkout, name), text);
      git(checkout, "add", ".");
      git(checkout, "commit", "-q", "-m", `Change ${name}`);
      return pushAgain(remote, checkout);
    },
    /** A runner started when the next poll is due, until its work is done: the poll's record. */
    async poll(drivers = agent({})): Promise<PollRecord> {
      now += 60_000;
      const before = stored((store) => store.polls("after-landing")).length;
      const out = await ofs(["start", "--drain"], drivers);
      const polls = stored((store) => store.polls("after-landing"));
      expect(polls, out).toHaveLength(before + 1);
      return present(polls.at(-1), "a poll");
    },
    tasks: () => stored((store) => store.listTasks()).map(({ id }) => id),
    worktrees: () => git(checkout, "worktree", "list"),
  };
}

describe.concurrent("the automation after-landing", () => {
  it("starts one task for a landed change that broke a guarantee, and never a second", async () => {
    const app = await landed({ speed: "53" }, { ...APPLICATION, ...LOCKED });
    expect(app.asked).toBe(true);
    const mender = agent({ speed: "42" });
    const first = await app.poll(mender);
    expect(first, first.output).toMatchObject({ result: "ok", items: 1 });
    expect(first.started.map(({ key }) => key)).toEqual([
      `speed@${app.commit()}`,
    ]);
    const [{ taskId } = { taskId: "" }] = first.started;
    const { request, status } = await app.show(taskId);
    expect(status).toBe("completed");
    expect(request).toContain("The guarantee `speed` is broken on main");
    expect(request).toContain("Before: 41 ms\nNow: 53 ms\nLimit: 50 ms\n");
    expect(request).toContain(app.commit());
    expect(request).toContain(`Landed by: task ${app.task}`);
    expect(mender.calls().length).toBeGreaterThan(0);

    // Each poll is a runner started anew. The breakage is still there: the mend has not landed.
    const idle = agent({});
    const again = { result: "ok", items: 1, new: 0, started: [] };
    expect(await app.poll(idle)).toMatchObject(again);
    // Nor when another change lands on the broken branch. It takes the lock file out: the looks so
    // far have installed the application, and the later ones need not.
    rmSync(join(app.checkout, "package-lock.json"));
    app.push("README.md", "More words.\n");
    expect(await app.poll(idle)).toMatchObject(again);
    expect(app.tasks()).toEqual([app.task, taskId]);

    // The mend lands, and the same guarantee breaks anew: that is another breakage.
    app.push("speed", "42");
    expect(await app.poll(idle)).toMatchObject({ result: "ok", items: 0 });
    expect(idle.calls()).toEqual([]);
    const anew = app.push("speed", "60");
    const { started } = await app.poll(mender);
    expect(started.map(({ key }) => key)).toEqual([`speed@${anew}`]);
  });

  it("starts nothing and calls no model for a change that keeps every guarantee, then says what it could not measure in the poll's record, and claims no breakage by it", async () => {
    const app = await landed({ speed: "42" });
    expect(app.asked).toBe(false);
    const idle = agent({});
    const nothing = { result: "ok", items: 0, started: [] };
    expect(await app.poll(idle)).toMatchObject(nothing);
    expect(await app.poll(idle)).toMatchObject(nothing);
    expect(app.tasks()).toEqual([app.task]);
    expect(idle.calls()).toEqual([]);
    expect(app.worktrees()).not.toContain("after-landing");

    const unread = app.push("guarantees.yaml", "version: 7\n");
    const failed = await app.poll(idle);
    expect(failed).toMatchObject({ result: "failed", exitCode: 1, items: 0 });
    expect(failed.output).toContain(`${unread} could not be measured: `);
    // Said once: the next poll has nothing to say.
    expect(await app.poll(idle)).toMatchObject({ result: "ok", items: 0 });
    expect(app.tasks()).toEqual([app.task]);

    // One guarantee that cannot be measured does not hide another that is broken.
    app.push("guarantees.yaml", APPLICATION["guarantees.yaml"]);
    app.push("speed", "fast");
    const slower = app.push("drift", "120");
    const half = await app.poll(idle);
    expect(half).toMatchObject({ result: "failed", started: [] });
    expect(half.output).toContain(`${slower}: speed could not be measured: `);
    expect(idle.calls()).toEqual([]);
    // Better than where the task started, and still past what the landing broke: not mended.
    const { started } = await app.poll(agent({ drift: "115" }));
    expect(started.map(({ key }) => key)).toEqual([`drift@${slower}`]);
    const task = await app.show(started[0]?.taskId ?? "");
    expect(task.request).toContain(
      "Before: 100 ms\nNow: 120 ms\nLimit: 100 ms",
    );
    expect(task.request).toContain("Landed by: no task of this factory");
    expect(task.visits).toMatchObject({ broken: 1, implement: 3, mended: 3 });
    expect(task.status).toBe("waiting_gate");

    // The command the request gives checks the guarantee, and against the number before.
    const [, command = ""] = /`node (.+?)`/.exec(task.request) ?? [];
    const checked = spawnSync(process.execPath, command.split(" "), {
      cwd: app.checkout,
      encoding: "utf8",
    });
    expect(checked.stdout).toContain("broken: drift: 120 ms is worse than");
    expect(checked.status).toBe(1);
  });

  it("loses no breakage to a later landing or to a look that was stopped", async () => {
    const app = await landed({ speed: "42" });
    await app.poll();
    // The second landing is no worse than the first, which is what `pin: base` holds it against.
    const slower = app.push("drift", "120");
    app.push("README.md", "More words.\n");
    // A look whose list reached nobody, as when the runner is killed.
    execFileSync(process.execPath, ["landed/list.mjs"], {
      cwd: app.factory,
      env: { ...process.env, ...app.env, OFS_HOME: app.home },
      stdio: "pipe",
    });
    const { started } = await app.poll(agent({ drift: "104" }));
    expect(started.map(({ key }) => key)).toEqual([`drift@${slower}`]);
    const task = await app.show(started[0]?.taskId ?? "");
    expect(task.visits).toMatchObject({ implement: 1, mended: 1 });
    expect(task.status).toBe("completed");
    app.push("drift", "100");
    const larger = app.push("size", "12");
    const next = await app.poll(agent({ size: "10" }));
    expect(next.started.map(({ key }) => key)).toEqual([`size@${larger}`]);
    // A person accepts the number by moving its pin: nothing is broken any more.
    app.push(
      "guarantees.yaml",
      APPLICATION["guarantees.yaml"].replace("pin: 10", "pin: 12"),
    );
    expect(await app.poll()).toMatchObject({ result: "ok", items: 0 });
  });
});

const read = (path: string) =>
  readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replaceAll(
    "\r\n",
    "\n",
  );

/** The lines without their indentation and comments, each on a line of its own. */
const plain = (text: string) =>
  `\n${text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"))
    .join("\n")}\n`;

describe("docs/guarantees.md, where a finding can go", () => {
  it("shows lines that the example has", () => {
    const [, section = ""] = read("docs/guarantees.md").split(
      "\n## Where a finding can go\n",
    );
    const blocks = [
      ...(section.split("\n## ")[0] ?? "").matchAll(/```yaml\n([^`]*)```/g),
    ].map(([, block = ""]) => plain(block));
    expect(blocks).toHaveLength(4);
    const folder = "examples/guarantees/factory";
    const example = plain(
      read(`${folder}/factory.yaml`) +
        read(`${folder}/automations/after-landing/automation.md`),
    );
    for (const block of blocks) expect(example).toContain(block);
  });
});
