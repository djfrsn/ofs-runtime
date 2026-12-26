// @module-tag protection
/**
 * What the stage `mend` decides about a failure on main (`factory/land/mend.mjs`; docs/delivery.md,
 * "When the target branch is red"): which landing broke it, when a change is taken back out, and when
 * a person is asked. The script runs on real repositories with a fake forge (`mend-setup.ts`).
 */
import { describe, expect } from "vitest";
import { culpritOf, decide } from "../../factory/land/mend.mjs";
import { BESIDE } from "../helpers/beside.js";
import { commitAgain } from "../helpers/repo-again.js";
import { git } from "./direct-repos.js";
import {
  forge,
  inBrowser,
  type MadeRun,
  NO_BUILD,
  onWindows,
  type Red,
} from "./main-forge.js";
import { headOf, it, type Mending, RUN, TASK, tagged } from "./mend-setup.js";

const PLAIN = "test/cli/greet.test.ts";
const SAVED = "test/exec/saved.test.ts";

/** Main as the forge tested it: the first commit green, and `red` red in both attempts. */
const twiceRed = (m: Mending, red: string, what: Red[]): MadeRun[] => [
  { id: RUN, sha: red, red: what, attempt: 2 },
  { id: RUN - 1, sha: m.green },
];

/** What the forge found when it ran the failure on each commit. */
const searched = (
  red: string,
  ended: Record<string, "success" | "failure">,
) => ({
  run: {
    id: 70,
    sha: red,
    title: `suspects ${red.slice(0, 12)}-${TASK}`,
  },
  ended,
});

const ended = (...how: string[]) =>
  new Map(how.map((one, i) => [String(i), one]));

describe("who broke it", () => {
  const commits = ["0", "1", "2", "3"];

  it("is the landing from which on it fails, when it passes on all before", () => {
    expect(
      culpritOf(commits, ended("success", "success", "failure", "failure")),
    ).toEqual({ sha: "2" });
  });

  it.each([
    ["fails before the landings too", ["failure", "failure", "failure"]],
    ["comes and goes", ["success", "failure", "success", "failure"]],
    ["passes on the red commit", ["success", "failure", "failure", "success"]],
    ["was cut off on one", ["success", "cancelled", "failure", "failure"]],
  ])("is not told when it %s", (_, how) => {
    const said = culpritOf(commits, ended(...how));
    expect(said.sha).toBeUndefined();
    expect(said.why).toBeDefined();
  });
});

describe("whether the change comes out", () => {
  const all = {
    twice: true,
    weighty: [{ why: "a test of the group data fails" }],
    landing: "a".repeat(40),
    without: true,
  };

  it("needs a failure that weighs, twice, and not without the change", () => {
    expect(decide(all).result).toBe("revert");
    expect(decide({ ...all, weighty: [] }).result).toBe("fix");
    expect(decide({ ...all, twice: false }).result).toBe("fix");
    expect(decide({ ...all, without: false }).result).toBe("fix");
    expect(decide({ ...all, landing: undefined }).result).toBe("fix");
  });
});

describe("mend.mjs", BESIDE, () => {
  it.for<[string, Red]>([
    ["Windows only", onWindows(PLAIN)],
    ["the browser", inBrowser("test/browser/next/inbox.test.ts")],
  ])(
    "AC4: has a failure on %s mended forward, naming the landing, and starts no search for one landing",
    async ([, red], { m }) => {
      const sha = m.land("Greet louder\n\nofs-task: t-abc123", {
        "greet.txt": "HI\n",
      });
      m.gh.script(forge({ main: twiceRed(m, sha, [red]) }));
      const ran = await m.run(sha);
      expect(ran.result, ran.err).toBe("fix");
      expect(ran.reason).toContain(`${sha.slice(0, 12)} "Greet louder"`);
      expect(ran.facts?.landing).toMatchObject({ sha, task: "t-abc123" });
      expect(ran.facts?.failures).toMatchObject([
        { system: red.job.startsWith("browser") ? "browser" : "Windows" },
      ]);
      // The implementer is told to take in the broken main first. Nothing was changed on main.
      expect(ran.start).toContain(sha);
      expect(m.at.tip()).toBe(sha);
      expect(m.asked()).toEqual([]);
    },
  );

  it("AC8: runs the same commit again first, and calls what passes then flaky", async ({
    m,
  }) => {
    const sha = m.land("Greet louder", { "greet.txt": "HI\n" });
    const red = [onWindows(SAVED)];
    m.gh.script(
      forge({
        main: [
          { id: RUN, sha, red },
          { id: RUN - 1, sha: m.green },
        ],
      }),
    );
    const first = await m.run(sha);
    expect(first.code, first.err).toBe(75);
    // A second look, or one after a stop, asks for nothing again.
    await m.run(sha);
    expect(m.asked()).toEqual([`run rerun ${RUN}`]);

    m.gh.script(forge({ main: [{ id: RUN, sha, attempt: 2 }] }));
    const ran = await m.run(sha);
    expect(ran.result, ran.err).toBe("flaky");
    expect(ran.flaky).toEqual([`${SAVED} > it works (Windows)`]);
    expect(headOf(m)).toBe(m.green);
  });

  it("AC5: takes the landing that lost saved data back out, once the forge has shown that it was that one", async ({
    m,
  }) => {
    const before = m.land("Add a file", { "other.txt": "o\n" });
    const breaks = m.land("Keep less", { [SAVED]: tagged("data") });
    const after = m.land("Add another", { "more.txt": "m\n" });
    const main = twiceRed(m, after, [onWindows(SAVED)]);
    m.gh.script(forge({ main }));
    const asked = await m.run(after);
    expect(asked.code, asked.err).toBe(75);
    expect(m.asked()).toEqual(["workflow run suspects.yml"]);

    m.gh.script(
      forge({
        main,
        suspects: [
          searched(after, {
            [m.green]: "success",
            [before]: "success",
            [breaks]: "failure",
            [after]: "failure",
          }),
        ],
      }),
    );
    const ran = await m.run(after);
    expect(ran.result, ran.err).toBe("revert");
    expect(ran.reason).toContain("a test of the group data fails, twice");
    expect(ran.facts?.landing?.sha).toBe(breaks);
    expect(headOf(m)).toBe(ran.commit);
    expect(git(m.tree, "log", "-1", "--format=%s")).toBe('Revert "Keep less"');
    // Only that landing is gone, and a run after a stop makes no second revert.
    expect(git(m.tree, "ls-files")).toBe("README.md\nmore.txt\nother.txt");
    expect((await m.run(after)).commit).toBe(ran.commit);

    // Nobody is asked for exactly this revert, and somebody is for anything more.
    m.logged([
      {
        type: "output.accepted",
        stage: "mend",
        payload: { outputs: { result: ran.result, facts: ran.facts } },
      },
    ]);
    const gate = () =>
      m.run(after, ["unasked", "main"], { OFS_TASK_BASE: after });
    expect((await gate()).code).toBe(0);
    // Nor is anybody when another change landed while the forge checked the revert.
    m.land("Land meanwhile", { "next.txt": "n\n" });
    expect((await gate()).code).toBe(0);
    git(m.tree, "commit", "-q", "--allow-empty", "-m", "nothing more");
    expect((await gate()).code).toBe(0);
    git(m.tree, "rm", "-q", "more.txt");
    git(m.tree, "commit", "-q", "-m", "more");
    expect((await gate()).code).toBe(1);
  });

  it("AC5: takes out a landing after which main does not build, and keeps it when the failure was there before", async ({
    m,
  }) => {
    const sha = m.land("Break the build", { "greet.txt": "HI\n" });
    const main = twiceRed(m, sha, [NO_BUILD]);
    const how = (before: "success" | "failure") =>
      forge({
        main,
        suspects: [searched(sha, { [m.green]: before, [sha]: "failure" })],
      });
    m.gh.script(how("failure"));
    const kept = await m.run(sha);
    expect(kept.result, kept.err).toBe("fix");
    expect(kept.reason).toContain("the change is not taken back");

    m.gh.script(how("success"));
    const out = await m.run(sha);
    expect(out.result, out.err).toBe("revert");
    expect(out.reason).toContain("main does not build or start");
  });
});

describe("mend.mjs when main or the repair moved on", BESIDE, () => {
  it("mends forward when the revert does not apply any more", async ({ m }) => {
    const sha = m.land("Keep less", { [SAVED]: tagged("data") });
    m.land("Build on it", { [SAVED]: `${tagged("data")}// and more\n` });
    m.gh.script(
      forge({
        main: twiceRed(m, sha, [onWindows(SAVED)]),
        suspects: [searched(sha, { [m.green]: "success", [sha]: "failure" })],
      }),
    );
    const ran = await m.run(sha);
    expect(ran.result, ran.err).toBe("fix");
    expect(ran.reason).toContain("its revert does not apply");
  });

  it("says what git said when the task's branch cannot take the revert", async ({
    m,
  }) => {
    const sha = m.land("Lose the build", { "lost.txt": "x\n" });
    m.gh.script(
      forge({
        main: twiceRed(m, sha, [NO_BUILD]),
        suspects: [searched(sha, { [m.green]: "success", [sha]: "failure" })],
      }),
    );
    commitAgain(m.tree, { "own.txt": "x\n" }, "Work of its own");
    const own = headOf(m);
    const ran = await m.run(sha);
    expect(ran.code).toBe(1);
    expect(ran.err).toMatch(
      /cannot be put on the task's branch.* by hand; git said: fatal: \S/,
    );
    expect(headOf(m)).toBe(own);
  });

  it("leaves a failure alone that a newer commit no longer has", async ({
    m,
  }) => {
    const sha = m.land("Greet louder", { "greet.txt": "HI\n" });
    const next = m.land("Mend it", { "greet.txt": "Hi\n" });
    m.gh.script(
      forge({
        main: [
          { id: RUN + 1, sha: next },
          ...twiceRed(m, sha, [onWindows(PLAIN)]),
        ],
      }),
    );
    expect((await m.run(sha)).result).toBe("green");
  });

  it("AC3: takes a run that was cancelled before it began neither for a green main nor for a test of the repair", async ({
    m,
  }) => {
    const sha = m.land("Greet louder", { "greet.txt": "HI\n" });
    const red = twiceRed(m, sha, [onWindows(PLAIN)]);
    const over = () => ({ id: RUN + 1, sha: m.at.tip(), dropped: true });
    m.land("Mend it", { "greet.txt": "Hi\n" });
    m.gh.script(forge({ main: [over(), ...red] }));
    expect((await m.run(sha)).result).toBe("fix");

    git(m.tree, "fetch", "-q", "origin", "main");
    git(m.tree, "reset", "-q", "--hard", "FETCH_HEAD");
    commitAgain(m.tree, { "try.txt": "x\n" }, "Repair");
    const landed = await m.run(sha, ["land"]);
    expect(landed.result, landed.err).toBe("merged");
    m.gh.script(forge({ main: [over(), ...red] }));
    const ran = await m.run(sha);
    expect(ran.code, ran.err).toBe(75);
    expect(ran.waiting).toContain("not been tested");
  });

  it("asks its gate after two repairs that landed and did not help, and ends when one did", async ({
    m,
  }) => {
    const sha = m.land("Greet louder", { "greet.txt": "HI\n" });
    const red = [onWindows(PLAIN)];
    m.gh.script(forge({ main: twiceRed(m, sha, red) }));
    expect((await m.run(sha)).result).toBe("fix");
    expect((await m.run(sha, ["asks"])).code).toBe(1);

    /** A repair of the task lands, and main is tested with it. */
    const repair = async (id: number, how: Partial<MadeRun>) => {
      git(m.tree, "fetch", "-q", "origin", "main");
      git(m.tree, "reset", "-q", "--hard", "FETCH_HEAD");
      commitAgain(m.tree, { [`try-${id}.txt`]: "x\n" }, `Repair ${id}`);
      const landed = await m.run(sha, ["land"]);
      expect(landed.result, landed.err).toBe("merged");
      expect((await m.run(sha)).waiting).toContain("not been tested");
      m.gh.script(
        forge({
          main: [{ id, sha: m.at.tip(), ...how }, ...twiceRed(m, sha, red)],
        }),
      );
      return m.run(sha);
    };
    expect((await repair(RUN + 1, { red })).result).toBe("again");
    expect((await m.run(sha, ["asks"])).code).toBe(1);
    const second = await repair(RUN + 2, { red });
    expect(second.result, second.err).toBe("ask");
    expect(second.reason).toContain("2 repairs did not help");
    expect((await m.run(sha, ["asks"])).code).toBe(0);
    // A main that does not build does not say whether it helped.
    const blind = await repair(RUN + 3, {
      red: [{ ...NO_BUILD, job: "windows-checks" }],
    });
    expect(blind.code, blind.err).toBe(75);
    expect(blind.waiting).toContain("does not show whether the repair helped");
    // Another failure is another repair's: this one is done.
    const third = await repair(RUN + 4, { red: [onWindows(SAVED)] });
    expect(third.result, third.err).toBe("helped");
  });

  it("names what to do when no item started the task", async ({ m }) => {
    const ran = await m.run(m.green, [], { MEND_KEY: "" });
    expect(ran.code).toBe(1);
    expect(ran.err).toContain("set MEND_KEY to <commit>:<run>");
  });
});
