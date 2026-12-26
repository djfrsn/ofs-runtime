// @module-tag protection
/**
 * `ofs mark` (docs/execution.md, "Marks"): what is said of a commit reaches the tasks whose landed
 * change it holds, over a repository with real commits; who may give a mark; and that the same
 * command run again changes nothing.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseJson, useTemp } from "./helpers.js";
import { FACTORY, type StatesHome, statesHome } from "./states-kit.js";

const temp = useTemp();

const mark = (
  s: StatesHome,
  args: string[],
  env: NodeJS.ProcessEnv = {},
): ReturnType<StatesHome["run"]> =>
  s.run(["mark", ...args, "--factory", FACTORY], env);

const Said = z.array(
  z.looseObject({
    mark: z.string(),
    result: z.string(),
    commit: z.string(),
    tasks: z.array(z.string()),
  }),
);

/** What was said of the factory's commits, the newest first. */
const said = async (s: StatesHome) =>
  parseJson(Said, (await mark(s, ["--json"])).out);

const AGENT = { CLAUDECODE: "1" };

describe("a green mark", () => {
  it("reaches every task that landed with its commit or before, and none after", async () => {
    const s = await statesHome(temp);
    const [first, second] = [s.commit(), s.commit()];
    const older = await s.landed(first);
    const newer = await s.landed(second);
    const given = await mark(s, [
      "main-checks",
      "green",
      "--commit",
      second.slice(0, 10),
      "--link",
      "https://ci.example/7",
      "--reason",
      "all green",
    ]);
    expect(given.code, given.err).toBe(0);
    const third = await s.landed(s.commit());
    const payload = {
      mark: "main-checks",
      result: "green",
      commit: second,
      link: "https://ci.example/7",
      reason: "all green",
      by: "human",
    };
    expect(await s.marks(older)).toMatchObject([payload]);
    expect(await s.marks(newer)).toMatchObject([payload]);
    expect(await s.marks(third)).toEqual([]);
    expect((await s.states(older))?.states[2]).toMatchObject({
      name: "Done",
      reached: false,
      green: 1,
      of: 2,
    });
  });

  it("is not given twice by the same command, and is by a later one to what landed since", async () => {
    const s = await statesHome(temp);
    const [first, second] = [s.commit(), s.commit()];
    const newer = await s.landed(second);
    const args = ["main-checks", "green", "--commit", second];
    await mark(s, args);
    const again = await mark(s, args);
    expect(again.code, again.err).toBe(0);
    expect(again.out).toContain("nothing was recorded");
    expect(await said(s)).toHaveLength(1);

    // Nor after another commit was marked in between, as when a CI runs an old job again.
    await mark(s, ["main-checks", "green", "--commit", s.commit()]);
    expect((await mark(s, args)).out).toContain("nothing was recorded");
    expect(await said(s)).toHaveLength(2);

    // A task that lands an older commit late has the mark to come, and only it gets one.
    const late = await s.landed(first);
    expect((await mark(s, args)).out).toContain(`given to ${late}\n`);
    expect(await s.marks(newer)).toHaveLength(1);
    expect((await said(s)).map(({ tasks }) => tasks)).toEqual([
      [late],
      [],
      [newer],
    ]);
  });

  it("leaves where the task's time went as it was", async () => {
    const s = await statesHome(temp);
    const commit = s.commit();
    const task = await s.landed(commit);
    const times = async () => (await s.run(["show", task, "--times"])).out;
    const before = await times();
    expect(before).toContain("its first and last event");
    await mark(s, ["main-checks", "green", "--commit", commit]);
    expect(await s.marks(task)).toHaveLength(1);
    expect(await times()).toBe(before);
  });

  it("names the tasks it passed over because their commit is not known here", async () => {
    const s = await statesHome(temp);
    const lost = await s.landed("f".repeat(40));
    const { out } = await mark(s, [
      "main-checks",
      "green",
      "--commit",
      s.commit(),
    ]);
    expect(out).toContain(
      `passed over, no landed commit of theirs is known here: ${lost}\n`,
    );
    expect(await s.marks(lost)).toEqual([]);
  });
});

describe("a red mark", () => {
  it("is on no task without a name, and on the one that is named until it is green", async () => {
    const s = await statesHome(temp);
    const [first, second, third] = [s.commit(), s.commit(), s.commit()];
    const task = await s.landed(first);
    const red = ["main-checks", "red", "--commit", second];
    expect((await mark(s, red)).out).toContain("on no task");
    expect(await s.marks(task)).toEqual([]);
    expect(await said(s)).toMatchObject([
      { mark: "main-checks", result: "red", commit: second, tasks: [] },
    ]);

    await mark(s, [...red, "--task", task, "--reason", "two tests fail"]);
    expect(await s.shown(task)).toContain(
      `    Done: 0 of 2 green; main-checks is red for commit ${second.slice(0, 12)}: "two tests fail"`,
    );
    // Green for a commit from before the red one says nothing of it; for a later one it does.
    await mark(s, ["main-checks", "green", "--commit", first]);
    expect(await s.marks(task)).toHaveLength(1);
    await mark(s, ["main-checks", "green", "--commit", third]);
    expect((await s.states(task))?.states[2]?.green).toBe(1);
  });
});

describe("a mark only a person may give", () => {
  it("is refused to an agent, and nothing is recorded", async () => {
    const s = await statesHome(temp);
    const commit = s.commit();
    const task = await s.landed(commit);
    const args = ["tried", "green", "--commit", commit];
    s.declare({
      night: { commands: [{ factory: FACTORY, commands: ["say"] }] },
    });
    for (const as of [[], ["--as", "night"], ["--as", "nobody"]]) {
      const refused = await mark(s, [...args, ...as], AGENT);
      expect(refused.code, as.join(" ")).toBe(2);
      expect(refused.err).toContain("refusing to give");
    }
    expect(await s.marks(task)).toEqual([]);
    expect(await said(s)).toEqual([]);

    // The mark anybody may give takes the same agent, and says that it was one.
    const open = await mark(
      s,
      ["main-checks", "green", "--commit", commit],
      AGENT,
    );
    expect(open.code, open.err).toBe(0);
    expect(await s.marks(task)).toMatchObject([{ by: "agent" }]);
  });

  it("is given by a person, and by a delegate that has the command", async () => {
    const s = await statesHome(temp);
    const commit = s.commit();
    const mine = await s.landed(commit);
    const args = ["tried", "green", "--commit", commit];
    await mark(s, args);
    expect(await s.marks(mine)).toMatchObject([{ by: "human" }]);

    const theirs = await s.landed(commit);
    const rule = { factory: FACTORY, commands: ["mark" as const] };
    s.declare({ night: { commands: [rule] } });
    const given = await mark(s, [...args, "--as", "night"], AGENT);
    expect(given.code, given.err).toBe(0);
    expect(await s.marks(theirs)).toMatchObject([
      { by: "delegate", delegate: "night", rule },
    ]);
    // With every part green, the last state is reached.
    await mark(s, ["main-checks", "green", "--commit", commit]);
    expect((await s.states(theirs))?.reached).toBe("Done");
  });
});

it("a mark that cannot be meant is refused, and nothing is recorded", async () => {
  const s = await statesHome(temp);
  const [first, second] = [s.commit(), s.commit()];
  const task = await s.landed(second);
  const cases: [string[], string][] = [
    [["smoke", "green", "--commit", first], "main-checks, tried"],
    [["main-checks", "yellow", "--commit", first], "green or red"],
    [["main-checks", "green"], "for which commit"],
    [["main-checks", "green", "--commit", "main"], "is not a commit id"],
    [["main-checks", "green", "--commit", "e".repeat(40)], "fetch it there"],
    [
      ["main-checks", "green", "--commit", first, "--task", task],
      "does not hold the landed change",
    ],
    [
      ["main-checks", "green", "--commit", second, "--link", "file:///x"],
      "not an http address",
    ],
    [
      [
        "main-checks",
        "green",
        "--commit",
        second,
        "--link",
        "https://x/\u001b[2J",
      ],
      "not an http address",
    ],
    [
      ["main-checks", "green", "--commit", second, "--reason", "a\nb"],
      "one line",
    ],
  ];
  for (const [args, why] of cases) {
    const refused = await mark(s, args);
    expect(refused.code, args.join(" ")).toBe(2);
    expect(refused.err).toContain(why);
  }
  expect(await s.marks(task)).toEqual([]);
  expect(await said(s)).toEqual([]);
});
