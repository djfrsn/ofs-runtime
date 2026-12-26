// @module-tag protection
/**
 * `examples/pick-factory` end to end: the changes a request names go from the long-lived branch into
 * one pull request against the default branch, an agent mends the one that conflicts, and the
 * description says which.
 */
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { expect, it } from "vitest";
import { parse, parseDocument } from "yaml";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { useBuiltCli } from "../helpers/built-cli.js";
import { git } from "../helpers/delivery.js";
import {
  branchFactories,
  filesOf,
  movingClock,
} from "./branch-factories-kit.js";
import { present, saysOf, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();
const built = useBuiltCli("quick");
const YAML = "pick-factory/factory.yaml";

type Setup = Awaited<ReturnType<typeof branchFactories>>;

/** The files a commit changed, its author and its message. */
const madeOf = (at: Setup, commit: string) => ({
  files: at.changed(`${commit}^`, commit),
  author: git(at.remote, "log", "-1", "--format=%an", commit),
  message: git(at.remote, "log", "-1", "--format=%B", commit),
});

it("AC2: a pull request against main holds exactly the two changes the request names, and names them", async () => {
  const at = await branchFactories(temp, built.entry());
  const main = git(at.remote, "rev-parse", "main");
  const landed = taskIdFrom(
    (await at.run("branch-factory", ["Add file one", "--branch", "epic"])).out,
  );
  at.push("epic", { "two.txt": "two\n" }, "Add two");
  const third = at.push("epic", { "three.txt": "three\n" }, "Add three");
  const epic = git(at.remote, "rev-parse", "epic");
  const [first] = at.commits("epic");

  const run = await at.run("pick-factory", [
    `Take ${third.slice(0, 8)} and ${landed} from epic`,
  ]);
  expect(run.out, run.err).toMatch(saysOf(taskIdFrom(run.out), "completed"));

  const { base, head, body } = at.pullRequest();
  expect(base).toBe("main");
  expect(at.changed("main", head)).toEqual(["one.txt", "three.txt"]);
  // In the order of the branch, each with its author and its message.
  expect(at.commits(head).map((commit) => madeOf(at, commit))).toMatchObject([
    {
      files: ["one.txt"],
      message: expect.stringContaining(`cherry picked from commit ${first}`),
    },
    {
      files: ["three.txt"],
      author: "Ada",
      message: `Add three\n\n(cherry picked from commit ${third})`,
    },
  ]);
  expect(body).toContain(`- ${first?.slice(0, 9)} Add file one (${landed})\n`);
  expect(body).toContain(`- ${third.slice(0, 9)} Add three\n`);
  expect(body).not.toContain("Add two");
  expect(body).not.toContain("mended");
  // Nothing is merged.
  expect(git(at.remote, "rev-parse", "main", "epic")).toBe(`${main}\n${epic}`);
}, 90_000);

/** `epic` and `main` changed the greeting in two ways; a second change of `epic` is beside it. */
function conflicting(at: Setup) {
  const greeting = at.push("epic", { "greeting.txt": "Hello, you\n" }, "Greet");
  const two = at.push("epic", { "two.txt": "two\n" }, "Add two");
  at.push("main", { "greeting.txt": "Good day\n" }, "Be polite");
  return { greeting, two };
}

const mend = (answer: FakeRule["reply"]): FakeRule => ({
  kind: "stage",
  stage: "mend",
  reply: answer,
});
const MENDED = { mended: "Both changed the greeting; it says both." };

it("AC3: an agent mends the change that conflicts, and the pull request says which one it was", async () => {
  const at = await branchFactories(temp, built.entry(), {
    rules: [
      // The first answer leaves the conflict markers, which is sent back.
      mend((turn) =>
        turn.meta.attempt === 1
          ? reply.done(MENDED)
          : reply.done(MENDED, {
              files: { "greeting.txt": "Good day, you\n" },
            }),
      ),
    ],
  });
  const { greeting, two } = conflicting(at);
  const run = await at.run("pick-factory", [
    `Take ${greeting}, ${two} from epic`,
  ]);
  const task = taskIdFrom(run.out);
  expect(run.out, run.err).toMatch(saysOf(task, "completed"));
  expect(at.outputs("pick-factory", task, "pick")).toMatchObject([
    { result: "conflict", commit: greeting, files: ["greeting.txt"] },
    { result: "picked" },
  ]);
  expect(at.turns().filter((stage) => stage === "mend")).toHaveLength(2);

  const { head, body } = at.pullRequest();
  expect(at.commits(head).map((commit) => madeOf(at, commit))).toEqual([
    {
      files: ["greeting.txt"],
      author: "Ada",
      message: `Greet\n\n(cherry picked from commit ${greeting})\nConflict-mended-by: task ${task}`,
    },
    {
      files: ["two.txt"],
      author: "Ada",
      message: `Add two\n\n(cherry picked from commit ${two})`,
    },
  ]);
  expect(git(at.remote, "show", `${head}:greeting.txt`)).toBe("Good day, you");
  expect(body).toContain(
    `- ${greeting.slice(0, 9)} Greet — conflicted, mended by an agent\n`,
  );
  expect(body).toContain(`- ${two.slice(0, 9)} Add two\n`);
}, 90_000);

it("says that a change was mended also when the agent finished the pick itself", async () => {
  const at = await branchFactories(temp, built.entry(), {
    rules: [
      mend((turn) => {
        writeFileSync(join(turn.cwd, "greeting.txt"), "Good day, you\n");
        git(turn.cwd, "add", "-A");
        git(turn.cwd, "-c", "core.editor=true", "cherry-pick", "--continue");
        return reply.done(MENDED);
      }),
    ],
  });
  const { greeting } = conflicting(at);
  const run = await at.run("pick-factory", [`Take ${greeting} from epic`]);
  expect(run.out, run.err).toMatch(saysOf(taskIdFrom(run.out), "completed"));
  const { head, body } = at.pullRequest();
  expect(at.commits(head)).toHaveLength(1);
  expect(body).toContain("Greet — conflicted, mended by an agent\n");
}, 90_000);

/** What the agent was told at each of its turns at the stage `mend`, by the turn's attempt. */
const toldBy = (
  told: string[],
  answer: (attempt: number, cwd: string) => void,
) =>
  mend((turn) => {
    told.push(turn.prompt);
    answer(turn.meta.attempt ?? 1, turn.cwd);
    return reply.done(MENDED);
  });

it("takes the files that conflicted and no other: a stray file is sent back, staged or not", async () => {
  const told: string[] = [];
  const at = await branchFactories(temp, built.entry(), {
    rules: [
      toldBy(told, (attempt, cwd) => {
        writeFileSync(join(cwd, "greeting.txt"), "Good day, you\n");
        if (attempt === 1) writeFileSync(join(cwd, "notes.txt"), "stray\n");
        if (attempt === 2) git(cwd, "add", "notes.txt");
        if (attempt === 3) git(cwd, "rm", "-q", "-f", "notes.txt");
      }),
    ],
  });
  // The change has a file beside the one that conflicts, which git stages by itself.
  const both = { "greeting.txt": "Hello, you\n", "two.txt": "two\n" };
  const greeting = at.push("epic", both, "Greet");
  at.push("main", { "greeting.txt": "Good day\n" }, "Be polite");
  const run = await at.run("pick-factory", [`Take ${greeting} from epic`]);
  expect(run.out, run.err).toMatch(saysOf(taskIdFrom(run.out), "completed"));
  expect(told).toHaveLength(3);
  for (const again of told.slice(1))
    expect(again).toContain("what you did to: notes.txt");
  const { head } = at.pullRequest();
  expect(at.changed("main", head)).toEqual(["greeting.txt", "two.txt"]);
}, 90_000);

it("says that a binary conflict left untouched is not mended", async () => {
  const told: string[] = [];
  const at = await branchFactories(temp, built.entry(), {
    rules: [
      toldBy(told, (attempt, cwd) => {
        if (attempt === 2) writeFileSync(join(cwd, "logo.bin"), "\0both");
      }),
    ],
  });
  const logo = at.push("epic", { "logo.bin": "\0epic" }, "Add the logo");
  at.push("main", { "logo.bin": "\0main" }, "Add another logo");
  const run = await at.run("pick-factory", [`Take ${logo} from epic`]);
  expect(run.out, run.err).toMatch(saysOf(taskIdFrom(run.out), "completed"));
  expect(told).toHaveLength(2);
  expect(told[1]).toContain(
    "not mended, these files are as the conflict left them: logo.bin",
  );
  const { head } = at.pullRequest();
  expect(git(at.remote, "show", `${head}:logo.bin`)).toBe("\0both");
}, 90_000);

it("goes on where a stopped run left off: no change twice, and no conflict passed over", async () => {
  const at = await branchFactories(temp, built.entry());
  const first = at.push("epic", { "one.txt": "one\n" }, "Add one");
  const { greeting } = conflicting(at);
  // The script by itself, in a clone on a branch of its own, with an `ofs` that knows the request.
  const work = join(temp("work"), "work");
  git(at.remote, "clone", "-q", at.remote, work);
  const bin = temp("fake-ofs");
  const request = JSON.stringify({
    request: `Take ${first} ${greeting} from epic`,
  });
  writeFileSync(join(bin, "show.json"), request);
  writeFileSync(join(bin, "ofs"), `#!/bin/sh\ncat "${bin}/show.json"\n`);
  chmodSync(join(bin, "ofs"), 0o755);
  writeFileSync(join(bin, "ofs.cmd"), `@type "${join(bin, "show.json")}"\r\n`);
  const outputs = join(bin, "outputs.json");
  const pick = (...args: string[]): string => {
    execFileSync(process.execPath, ["pick-factory/pick.mjs", ...args], {
      cwd: work,
      stdio: "pipe",
      env: {
        ...process.env,
        PATH: `${bin}${delimiter}${process.env["PATH"]}`,
        OFS_TASK_ID: "t-again1",
        OFS_TASK_BASE: git(work, "rev-parse", "origin/main"),
        OFS_OUTPUTS_FILE: outputs,
      },
    });
    return readFileSync(outputs, "utf8");
  };
  const picked = () => git(work, "log", "--format=%s", "origin/main..HEAD");
  const conflict = pick();
  expect(conflict).toContain(`"result":"conflict","commit":"${greeting}"`);
  // Stopped before the runtime saw it end: nobody has mended the conflict, and it is reported again.
  expect(pick()).toBe(conflict);
  expect(picked()).toBe("Add one");
  expect(() => pick("mended")).toThrow("still hold conflict markers");
  // The check that finishes the mended pick, twice as well.
  writeFileSync(join(work, "greeting.txt"), "Good day, you\n");
  pick("mended");
  pick("mended");
  expect(picked()).toBe("Greet\nAdd one");
  const done = pick();
  expect(done).toContain('"result":"picked"');
  expect(pick()).toBe(done);
  expect(picked()).toBe("Greet\nAdd one");
}, 60_000);

it("leaves out what main has already, and opens no pull request when that is all", async () => {
  const at = await branchFactories(temp, built.entry());
  const two = at.push("epic", { "two.txt": "two\n" }, "Add two");
  const three = at.push("epic", { "three.txt": "three\n" }, "Add three");
  at.push("main", { "two.txt": "two\n" }, "Two, by another road");
  const none = await at.run("pick-factory", [`Take ${two} from epic`]);
  expect(none.out, none.err).toMatch(saysOf(taskIdFrom(none.out), "completed"));
  expect(at.gh.calls()).toEqual([]);

  await at.run("pick-factory", [`Take ${two} and ${three} from epic`]);
  const { head, body } = at.pullRequest();
  expect(at.changed("main", head)).toEqual(["three.txt"]);
  expect(body).toContain("Add two — left out: already there\n");
}, 90_000);

it("says what is wrong with a request, before any turn", async () => {
  const at = await branchFactories(temp, built.entry());
  const on = at.push("main", { "main.txt": "main\n" }, "On main");
  for (const [request, said] of [
    ["Bring the gift message over", "the request names no changes"],
    ["Take the gifts from epic", "is no task and no commit"],
    ["Take t-zzzzzz from epic", "epic holds no commit of t-zzzzzz"],
    [`Take ${on} from epic`, `epic holds no commit of ${on}`],
  ] as const) {
    const run = await at.run("pick-factory", [request]);
    expect(run.out + run.err).toContain(said);
  }
  expect(at.turns()).toEqual([]);
}, 90_000);

it("AC4: the team's check is one line, and when it fails nothing is pushed", async () => {
  const named = Object.entries(filesOf("pick-factory"))
    .filter(([path]) => !path.endsWith("README.md"))
    .flatMap(([, text]) => text.split("\n"))
    .filter((line) => /npm (?:ci|test|run)/.test(line));
  expect(named).toHaveLength(1);
  const at = await branchFactories(temp, built.entry(), {
    edit: (files) => {
      files[YAML] = (files[YAML] ?? "").replace(
        /(command: )npm .*/,
        "$1echo the tests of the team said no && exit 3",
      );
    },
  });
  const two = at.push("epic", { "two.txt": "two\n" }, "Add two");
  const run = await at.run("pick-factory", [`Take ${two} from epic`]);
  expect(run.out + run.err).toContain("the tests of the team said no");
  expect(git(at.remote, "branch", "--list", "ofs/*")).toBe("");
  expect(at.gh.calls()).toEqual([]);
}, 60_000);

it("the check on another service that the README shows starts one run and looks again until it passed", async () => {
  const readme = filesOf("pick-factory")["pick-factory/README.md"] ?? "";
  const shown = /```yaml\n([\s\S]*?)```/.exec(readme)?.[1];
  const { run: elsewhere }: { run: unknown } = parse(
    present(shown, "the README's example"),
  );
  const at = await branchFactories(temp, built.entry(), {
    edit: (files) => {
      const factory = parseDocument(files[YAML] ?? "");
      factory.setIn(
        ["blueprint", "stages", "check", "x-ofs", "run"],
        factory.createNode(elsewhere),
      );
      files[YAML] = factory.toString();
    },
  });
  // The service: a run is over at the third look.
  const log = join(at.bin, "service.log");
  writeFileSync(
    join(at.bin, "your-tests"),
    `#!/bin/sh\necho "$*" >> "${log}"\n[ "$1" = start ] && { echo run-1; exit 0; }\n[ "$(grep -c status "${log}")" -ge 3 ] || exit 75\n`,
    { mode: 0o755 },
  );
  const two = at.push("epic", { "two.txt": "two\n" }, "Add two");
  const clock = movingClock();
  try {
    const run = await at.run("pick-factory", [`Take ${two} from epic`], {
      now: clock.now,
    });
    expect(run.out, run.err).toMatch(saysOf(taskIdFrom(run.out), "completed"));
  } finally {
    clock.stop();
  }
  expect(existsSync(log) && readFileSync(log, "utf8")).toBe(
    "start\nstatus run-1\nstatus run-1\nstatus run-1\n",
  );
  expect(at.pullRequest().base).toBe("main");
}, 90_000);
