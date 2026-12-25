/**
 * The command of the automation `after-landing` (`factory/landed/list.mjs`), run as the program a
 * poll runs: what it measures, once for each commit that landed, and what it lists. A local bare
 * repository is the remote. A fake `ofs` answers for the runtime and writes down each `ofs exec`;
 * the checker's answer is made up, a file of the commit it is asked about.
 */
import { execFile } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { pollItems } from "../../src/runtime/poll-items.js";
import { BESIDE } from "../helpers/beside.js";
import { git, makeDeliveryRepos } from "../helpers/delivery.js";
import { useTemp } from "../runtime/helpers.js";

const SCRIPT = fileURLToPath(
  new URL("../../factory/landed/list.mjs", import.meta.url),
);
const temp = useTemp("file");

/** What the script is to run for one commit, as `ofs` gets it: the install, then the measure. */
const ONE_LOOK = [
  [
    "--weight",
    "3",
    "--",
    "npm ci --no-audit --no-fund --prefix app && npm ci --no-audit --no-fund",
  ],
  "--weight all -- node guarantees/check.mjs --json --kind budget".split(" "),
];

/** A made-up answer of the checker: each budget's status by its id. */
const answer = (budgets: Record<string, "kept" | "broken" | "error">) =>
  JSON.stringify({
    version: 1,
    findings: Object.entries(budgets).map(([id, status]) => ({
      id,
      kind: "budget",
      status,
      says: "It is quick.",
      measured: status === "error" ? null : 300,
      limit: 250,
      unit: "ms",
      message: `${id} is ${status}.`,
    })),
    errors: [],
  });

const FAKE_OFS = `
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
const [command, ...args] = process.argv.slice(2);
const said = (name) => process.stdout.write(readFileSync(join(import.meta.dirname, name), "utf8"));
if (command === "exec") {
  appendFileSync(join(import.meta.dirname, "exec.log"), JSON.stringify(args) + "\\n");
  if (args.includes("guarantees/check.mjs")) process.stdout.write(readFileSync("answer.json"));
} else said(command + ".json");
`;

interface Task {
  id: string;
  status: string;
  trigger?: { automation: string; key: string };
}
const DONE: Task = { id: "t-abc123", status: "completed" };
/** The task the runtime started for the item with this key. */
const started = (key: string, id: string): Task => ({
  id,
  status: "queued",
  trigger: { automation: "after-landing", key },
});

function setup(first: string) {
  const home = temp("home");
  const bin = temp("bin");
  const { checkout } = makeDeliveryRepos(temp("remote"), temp("checkout"), {
    "answer.json": first,
  });
  const say = <T>(name: string, value: T) =>
    writeFileSync(join(bin, `${name}.json`), JSON.stringify(value));
  const program = join(bin, "ofs.mjs");
  writeFileSync(program, FAKE_OFS);
  const run = `"${process.execPath}" "${program}"`;
  writeFileSync(join(bin, "ofs"), `#!/bin/sh\nexec ${run} "$@"\n`, {
    mode: 0o755,
  });
  writeFileSync(join(bin, "ofs.cmd"), `@${run} %*\r\n`);
  say("tasks", [DONE]);
  say("show", { repositories: [{ checkout }] });
  say("triggers", { polls: [] });
  const log = join(bin, "exec.log");
  return {
    tasks: (tasks: Task[]) => say("tasks", tasks),
    recorded: (output: string) => say("triggers", { polls: [{ output }] }),
    /** A commit that lands on main with this answer of its checker; its id. */
    land(text: string, message = "Change it"): string {
      writeFileSync(join(checkout, "answer.json"), text);
      git(checkout, "commit", "-q", "--allow-empty", "-am", message);
      git(checkout, "push", "-q", "origin", "main");
      return git(checkout, "rev-parse", "HEAD");
    },
    head: () => git(checkout, "rev-parse", "HEAD"),
    /** One look: what it listed, and what it ran through the pool. */
    async look() {
      writeFileSync(log, "");
      const ran = await new Promise<{
        code: unknown;
        out: string;
        err: string;
      }>((done) => {
        const child = execFile(
          process.execPath,
          [SCRIPT],
          {
            env: {
              ...process.env,
              OFS_HOME: home,
              PATH: `${bin}${delimiter}${process.env["PATH"] ?? ""}`,
            },
          },
          (_, out, err) => done({ code: child.exitCode, out, err }),
        );
      });
      const { items, problem } = pollItems(ran.out);
      expect(problem).toBeUndefined();
      expect(existsSync(join(home, "after-landing/ofs-runtime-tree"))).toBe(
        false,
      );
      const execs: unknown[] = readFileSync(log, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((text) => JSON.parse(text));
      return { code: ran.code, err: ran.err, items, execs };
    },
  };
}

const NOTHING = { code: 0, err: "", items: [], execs: [] };

describe("factory/landed/list.mjs", BESIDE, () => {
  it("lists one item for each budget a landing broke, and nothing when nothing landed since", async () => {
    const app = setup(answer({ "start-time": "kept", "idle-memory": "kept" }));
    expect(await app.look()).toEqual({ ...NOTHING, execs: ONE_LOOK });
    expect(await app.look()).toEqual(NOTHING);

    const broken = answer({ "start-time": "broken", "idle-memory": "broken" });
    const commit = app.land(broken, "Be slower (task t-abc123)");
    const { code, items, execs } = await app.look();
    expect(code).toBe(0);
    expect(execs).toEqual(ONE_LOOK);
    expect(items).toMatchObject([
      { key: `start-time@${commit}`, ticket: "X-keep-start-time" },
      { key: `idle-memory@${commit}`, ticket: "X-keep-idle-memory" },
    ]);
    expect(items[0]?.request).toContain("Measured: 300 ms\nLimit: 250 ms\n");
    expect(items[0]?.request).toContain("Landed by: task t-abc123");
    // Without criteria this factory would start the task at `criteria` and not at `broken`.
    expect(items[0]?.criteria).toHaveLength(1);

    // The look was stopped before the runtime had started the second one's task.
    const first = started(`start-time@${commit}`, "t-first1");
    app.tasks([DONE, first]);
    const { items: left, ...rest } = await app.look();
    expect(rest).toEqual({ code: 0, err: "", execs: [] });
    expect(left.map(({ key }) => key)).toEqual([`idle-memory@${commit}`]);
    app.tasks([DONE, first, started(`idle-memory@${commit}`, "t-second")]);
    expect(await app.look()).toEqual(NOTHING);
  });

  it("measures each commit that landed once, and keeps a breakage's key until it is mended", async () => {
    const app = setup(answer({ "start-time": "kept" }));
    await app.look();
    const commit = app.land(answer({ "start-time": "broken" }));
    app.land(answer({ "start-time": "broken" }), "Another");
    const both = await app.look();
    expect(both.execs).toEqual([...ONE_LOOK, ...ONE_LOOK]);
    expect(both.items.map(({ key }) => key)).toEqual([`start-time@${commit}`]);
    app.land(answer({ "start-time": "kept" }), "Mend it");
    expect(await app.look()).toEqual({ ...NOTHING, execs: ONE_LOOK });
  });

  it("starts nothing for a commit that cannot be measured, says it, and does not measure it again", async () => {
    const app = setup("");
    const failed = await app.look();
    expect(failed).toMatchObject({ code: 1, items: [], execs: ONE_LOOK });
    const said = `${app.head()} could not be measured: the checker gave no answer`;
    expect(failed.err).toContain(said);
    app.recorded(failed.err);
    expect(await app.look()).toEqual(NOTHING);

    // One budget that cannot be measured does not hide another that is broken.
    const half = app.land(
      answer({ "start-time": "error", "idle-memory": "broken" }),
    );
    const partly = await app.look();
    expect(partly).toMatchObject({ code: 1, items: [] });
    expect(partly.err).toContain(`${half}: start-time could not be measured`);
    app.recorded(partly.err);
    const { items, execs } = await app.look();
    expect(items.map(({ key }) => key)).toEqual([`idle-memory@${half}`]);
    expect(execs).toEqual([]);
  });

  it("measures nothing before a task has completed, which names the checkout", async () => {
    const app = setup(answer({ "start-time": "broken" }));
    app.tasks([{ ...DONE, status: "running" }]);
    expect(await app.look()).toEqual(NOTHING);
  });
});
