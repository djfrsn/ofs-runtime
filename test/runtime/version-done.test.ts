// @module-tag protection
/**
 * Marking a released version done (docs/execution.md, "Marking a version done"), over a repository
 * with real commits: which tasks wait in a version and what to try of them, that an answer is
 * written whole or not at all, and that giving it again changes nothing.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { answerVersion } from "../../src/runtime/human.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { useTemp } from "./helpers.js";
import { FACTORY, type StatesHome, statesHome } from "./states-kit.js";

const temp = useTemp();

const done = (
  s: StatesHome,
  args: string[] = [],
  env: NodeJS.ProcessEnv = {},
) => s.run(["done", ...args, "--factory", FACTORY], env);

const Waiting = z.array(
  z.looseObject({
    version: z.string(),
    commit: z.string(),
    state: z.string().optional(),
    tasks: z.array(z.object({ id: z.string(), try: z.string().optional() })),
  }),
);

/** The versions that wait. The name a task gets from its request is left out. */
async function waiting(s: StatesHome) {
  const { out, err, code } = await done(s, ["--json"]);
  expect(code, err).toBe(0);
  return Waiting.parse(
    JSON.parse(out, (key, value: unknown) =>
      key === "name" || key === "standIn" ? undefined : value,
    ),
  );
}

const ids = async (s: StatesHome) =>
  (await waiting(s)).map(({ version, tasks }) => [
    version,
    tasks.map(({ id }) => id),
  ]);

const reopenings = async (s: StatesHome, task: string) =>
  (await s.run(["log", task, "--json"])).out
    .trim()
    .split("\n")
    .map((line) =>
      z
        .looseObject({ type: z.string(), payload: z.looseObject({}) })
        .parse(JSON.parse(line)),
    )
    .filter(({ type }) => type === "task.reopened")
    .map(({ payload }) => payload["reason"]);

/** Four tasks, each with a commit of its own, in version 1.4.0. */
async function fourReleased() {
  const s = await statesHome(temp);
  const tasks = [
    await s.toTry(s.commit(), "Open an exported note\nfrom a link"),
    await s.landed(s.commit()),
    await s.landed(s.commit()),
    await s.landed(s.commit()),
  ] as const;
  const commit = s.commit();
  await s.release("1.4.0", commit);
  return { s, tasks, commit };
}

describe("a version that waits", () => {
  it("holds each landed task once it is released, with one line of what to try", async () => {
    const s = await statesHome(temp);
    const criteria = join(temp("criteria"), "criteria.md");
    writeFileSync(
      criteria,
      "- Search #draft in the palette finds a draft\n- More",
    );
    const first = await s.toTry(
      s.commit(),
      "Open an exported note\nfrom a link",
    );
    const second = await s.landed(s.commit(), ["--criteria", criteria]);
    const third = await s.landed(s.commit());
    expect(await waiting(s)).toEqual([]);
    const commit = s.commit();
    await s.release("1.4.0", commit);
    const later = await s.landed(s.commit());
    expect(await waiting(s)).toMatchObject([
      {
        version: "1.4.0",
        commit,
        state: "Merged",
        tasks: [
          { id: first, try: "Open an exported note from a link" },
          { id: second, try: "Search #draft in the palette finds a draft" },
          { id: third },
        ],
      },
    ]);
    expect((await done(s)).out).toContain("1.4.0  Merged  3 tasks\n");
    // The newer one takes its place and holds the tasks of both.
    await s.release("1.5.0", s.commit());
    expect(await ids(s)).toEqual([["1.5.0", [first, second, third, later]]]);
  });

  it("is not there in a factory without a mark a person gives", async () => {
    const s = await statesHome(temp, [
      { name: "Done", marks: ["main-checks"] },
    ]);
    await s.toTry(s.commit(), "Open it");
    await s.release("1.4.0", s.commit());
    expect(await waiting(s)).toEqual([]);
  });

  it("is passed over while its commit is in no checkout here", async () => {
    const s = await statesHome(temp);
    const task = await s.landed(s.commit());
    await s.release("1.4.0", s.commit());
    await s.release("1.5.0", "e".repeat(40));
    expect(await ids(s)).toEqual([["1.4.0", [task]]]);
    const refused = await done(s, ["1.5.0"]);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("fetch it there");
  });
});

describe("the answer", () => {
  it("without a remark gives every task the mark, once, and nothing waits any more", async () => {
    const { s, tasks, commit } = await fourReleased();
    const given = await done(s, ["1.4.0"]);
    expect(given.code, given.err).toBe(0);
    expect(given.out).toContain("1.4.0: 4 done, 0 reopened");
    for (const task of tasks)
      expect(await s.marks(task)).toMatchObject([
        { mark: "tried", result: "green", commit, by: "human" },
      ]);
    expect(await waiting(s)).toEqual([]);
    const again = await done(s, ["1.4.0"]);
    expect(again.code, again.err).toBe(0);
    expect(again.out).toContain("nothing was recorded");
    for (const task of tasks) expect(await s.marks(task)).toHaveLength(1);
  });

  it("names the version by its commit too, also where the release named only a part of the id", async () => {
    const s = await statesHome(temp);
    const task = await s.landed(s.commit());
    const commit = s.commit();
    await s.release("release/1.4", commit.slice(0, 12));
    const given = await done(s, [commit]);
    expect(given.code, given.err).toBe(0);
    expect(given.out).toContain("release/1.4: 1 done");
    expect(await s.marks(task)).toMatchObject([{ mark: "tried", commit }]);
  });

  it("with a note opens that task again for it and marks the others, once", async () => {
    const { s, tasks } = await fourReleased();
    const [, wrong] = tasks;
    const args = ["1.4.0", "--wrong", `${wrong}=The page = empty`];
    expect((await done(s, args)).out).toContain("1.4.0: 3 done, 1 reopened");
    expect((await done(s, args)).out).toContain("nothing was recorded");
    for (const task of tasks) {
      const isWrong = task === wrong;
      expect(await s.marks(task)).toHaveLength(isWrong ? 0 : 1);
      expect(await reopenings(s, task)).toEqual(
        isWrong ? ["The page = empty"] : [],
      );
    }
    expect(await waiting(s)).toEqual([]);
  });

  it("given in two windows at once is written once", async () => {
    const { s, tasks } = await fourReleased();
    const [wrong, ...others] = tasks;
    const answer = {
      version: "1.4.0",
      done: others,
      wrong: [{ task: wrong, note: "It is empty" }],
    };
    const windows = [openRuntime({ env: s.env }), openRuntime({ env: s.env })];
    const both = await Promise.all(
      windows.map((runtime) =>
        answerVersion(runtime, answer, { factory: FACTORY }),
      ),
    );
    for (const runtime of windows) await runtime.close();
    expect(both.map(({ unchanged }) => unchanged).toSorted()).toEqual([
      false,
      true,
    ]);
    expect(await reopenings(s, wrong)).toEqual(["It is empty"]);
    for (const task of others) expect(await s.marks(task)).toHaveLength(1);
  });

  it("that disagrees with what was said meanwhile, or cannot be meant, records nothing", async () => {
    const { s, tasks } = await fourReleased();
    const [first, second, third] = tasks;
    await done(s, ["1.4.0", "--wrong", `${first}=It is empty`]);
    const fifth = await s.landed(s.commit());
    await s.release("1.5.0", s.commit());
    const cases: [string[], string][] = [
      // Another window said of the first task that it is empty, and of the second that it works.
      [["--wrong", `${first}=It is slow`], "does not wait in version"],
      [["--wrong", `${second}=It is slow`], "does not wait in version"],
      [["--wrong", `${fifth}= `], "say what is wrong"],
      [["--wrong", `${fifth}=a`, `${fifth}=b`], "named twice"],
      [["--wrong", "nothing"], "is not <task>="],
    ];
    for (const [args, why] of cases) {
      const refused = await done(s, ["1.5.0", ...args]);
      expect(refused.code, args.join(" ")).toBe(2);
      expect(refused.err).toContain(why);
    }
    expect((await done(s, ["2.0.0"])).err).toContain(
      'released no version "2.0.0"',
    );
    expect(await s.marks(fifth)).toEqual([]);
    expect(await s.marks(third)).toHaveLength(1);
    expect(await reopenings(s, first)).toEqual(["It is empty"]);
    expect(await ids(s)).toEqual([["1.5.0", [fifth]]]);
  });

  it("is a person's, or a delegate's who may mark, and reopen where something is wrong", async () => {
    const { s, tasks } = await fourReleased();
    const agent = { CLAUDECODE: "1" };
    const refused = await done(s, ["1.4.0"], agent);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("mark a version done");
    const may = (commands: ("mark" | "reopen")[]) =>
      s.declare({ night: { commands: [{ factory: FACTORY, commands }] } });
    const args = ["1.4.0", "--wrong", `${tasks[0]}=Empty`, "--as", "night"];
    may(["mark"]);
    expect((await done(s, args, agent)).err).toContain("gives it reopen");
    expect(await s.marks(tasks[1])).toEqual([]);
    may(["mark", "reopen"]);
    const given = await done(s, args, agent);
    expect(given.code, given.err).toBe(0);
    expect(await s.marks(tasks[1])).toMatchObject([
      { by: "delegate", delegate: "night" },
    ]);
  });
});
