/**
 * The command of the automation `self-healing` (`factory/poll/main.mjs`): which failures on main
 * start a repair, and which start none. It is run as the program a poll runs, with a fake `gh`.
 */
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { brokenOf, comparePath } from "../../factory/poll/main.mjs";
import { pollItems } from "../../src/runtime/poll-items.js";
import { BESIDE } from "../helpers/beside.js";
import { type GhReply, fakeGh } from "../helpers/fake-gh.js";
import { useTemp } from "../runtime/helpers.js";
import {
  forge,
  inBrowser,
  listed,
  type MadeRun,
  onWindows,
} from "./main-forge.js";

const SCRIPT = fileURLToPath(
  new URL("../../factory/poll/main.mjs", import.meta.url),
);
const temp = useTemp("file");
const sha = (n: number) => String(n).repeat(40);

async function poll(replies: GhReply[], found = true) {
  const gh = fakeGh(temp("main-poll"), replies, { found });
  const env = { ...process.env, ...gh.env, OFS_HOME: temp("home") };
  const ran = await new Promise<{ code: unknown; out: string; err: string }>(
    (done) => {
      const child = execFile(
        process.execPath,
        [SCRIPT],
        { env },
        (_, out, err) => done({ code: child.exitCode, out, err }),
      );
    },
  );
  return { code: ran.code, err: ran.err, ...pollItems(ran.out) };
}

/** Where the forge says which commits landed between two. */
const landed = (from: string, to: string, titles: Record<string, string>) => ({
  match: ["api", comparePath(from, to)],
  stdout: JSON.stringify({
    commits: Object.entries(titles).map(([id, message]) => ({
      sha: id,
      commit: { message },
    })),
  }),
});

/** The runs of main, newest first, as `brokenOf` reads them: each with the names that failed. */
function brokenIn(
  ...runs: (Partial<MadeRun> & { fails?: string[]; blind?: boolean })[]
) {
  const names = new Map<number, string[]>();
  const blind = new Set<number>();
  const made = runs.map(({ fails, blind: hides, ...run }, i) => {
    const id = 100 - i;
    names.set(id, fails ?? []);
    if (hides === true) blind.add(id);
    return listed({
      id,
      sha: sha(i),
      ...run,
      ...(fails !== undefined && { red: [] }),
    });
  });
  return brokenOf(made, (run) =>
    (names.get(run.id) ?? []).map((name) => ({
      key: name,
      system: "Windows",
      name,
      error: "",
      blind: blind.has(run.id),
    })),
  ).map(({ run, failures, before }) => ({
    run: run.id,
    failures: failures.map(({ name }) => name),
    before: before?.id,
  }));
}

describe("which failures start a repair", () => {
  it("AC4: is one for a failure that stands over several landings, by the run that saw it first", () => {
    expect(
      brokenIn({ fails: ["a"] }, { fails: ["a"] }, { fails: ["a"] }, {}),
    ).toEqual([{ run: 98, failures: ["a"], before: 97 }]);
  });

  it("is the same one past a run that could not say whether it is there", () => {
    const hidden = { fails: ["no build"], blind: true };
    expect(brokenIn({ fails: ["a"] }, hidden, { fails: ["a"] }, {})).toEqual([
      { run: 98, failures: ["a"], before: 97 },
    ]);
    expect(brokenIn({ fails: ["a"] }, hidden, {})).toEqual([
      { run: 100, failures: ["a"], before: 98 },
    ]);
  });

  it("is another one for what a later landing brought", () => {
    expect(brokenIn({ fails: ["a", "b", "c"] }, { fails: ["a"] }, {})).toEqual([
      { run: 99, failures: ["a"], before: 98 },
      { run: 100, failures: ["b", "c"], before: 99 },
    ]);
  });

  it("is none for what the newest result no longer shows, or while a run goes on again", () => {
    expect(brokenIn({}, { fails: ["a"] }, {})).toEqual([]);
    expect(brokenIn({ fails: ["a"], attempt: 2, going: true }, {})).toEqual([]);
  });

  it("AC9: reads past a run that has not ended and one the forge dropped for a newer commit", () => {
    expect(
      brokenIn({ going: true }, { dropped: true }, { fails: ["a"] }, {}),
    ).toEqual([{ run: 98, failures: ["a"], before: 97 }]);
  });
});

describe("factory/poll/main.mjs", BESIDE, () => {
  it("AC4: names every failure of every system, the landings and the errors' run, and gives criteria", async () => {
    const r = await poll([
      ...forge({
        main: [
          {
            id: 7,
            sha: sha(7),
            red: [
              onWindows("test/cli/greet.test.ts"),
              inBrowser("test/browser/next/inbox.test.ts"),
            ],
          },
          { id: 5, sha: sha(5) },
        ],
      }),
      landed(sha(5), sha(7), {
        [sha(6)]: "Greet louder\n\nwords",
        [sha(7)]: "Move the inbox",
      }),
    ]);
    expect(r.code, r.err).toBe(0);
    expect(r.problem).toBeUndefined();
    expect(r.items).toHaveLength(1);
    const [item] = r.items;
    expect(item?.key).toBe(`${sha(7)}:7`);
    for (const words of [
      "test/cli/greet.test.ts > it works (Windows)",
      "test/browser/next/inbox.test.ts > it opens (browser)",
      `${sha(6)} "Greet louder"`,
      `${sha(7)} "Move the inbox"`,
      "/actions/runs/7",
      "correct the test, or delete it",
    ])
      expect(item?.request).toContain(words);
    // Without criteria this factory would start the task at `criteria` and not at `mend`.
    expect(item?.criteria).toHaveLength(2);
  });

  it("names the job and the step of a failure that no test reports", async () => {
    const r = await poll([
      ...forge({
        main: [
          {
            id: 7,
            sha: sha(7),
            red: [{ job: "linux-checks", step: "Lint pins" }],
          },
          { id: 5, sha: sha(5) },
        ],
      }),
      landed(sha(5), sha(7), { [sha(7)]: "Greet louder" }),
    ]);
    expect(r.items[0]?.request, r.err).toContain(
      "linux-checks: Lint pins (Linux)",
    );
  });

  const ONE_RED: MadeRun = {
    id: 7,
    sha: sha(7),
    red: [onWindows("test/cli/greet.test.ts")],
  };
  const NAMED = "Greet louder (#12)\n\nTicket: X-greet\n\nofs-task: t-abc123";
  const NAMED_LINE = `- ${sha(7)} "Greet louder (#12)": pull request #12, task t-abc123, ticket X-greet`;

  it("AC1: names the pull request, the task and the ticket of the one change, as the cause", async () => {
    const r = await poll([
      ...forge({ main: [ONE_RED, { id: 5, sha: sha(5) }] }),
      landed(sha(5), sha(7), { [sha(7)]: NAMED }),
    ]);
    expect(r.items[0]?.request, r.err).toContain(
      `Landed since the last tested commit: one change, so it is the cause:\n\n${NAMED_LINE}\n`,
    );
  });

  it("AC2: names all of several changes as suspects, and none as the cause", async () => {
    const r = await poll([
      ...forge({ main: [ONE_RED, { id: 5, sha: sha(5) }] }),
      landed(sha(5), sha(7), {
        [sha(6)]: "Move the inbox (#11)",
        [sha(7)]: NAMED,
      }),
    ]);
    const request = r.items[0]?.request;
    expect(request, r.err).toContain(
      `2 changes. Each is a suspect, and which one is the cause is not known here:\n\n- ${sha(6)} "Move the inbox (#11)": pull request #11\n${NAMED_LINE}\n`,
    );
    expect(request).not.toContain("it is the cause");
  });

  it("AC4: starts the repair without an earlier tested commit, and says that the cause is not known", async () => {
    const r = await poll(forge({ main: [ONE_RED] }));
    expect(r.code, r.err).toBe(0);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]?.request).toContain("The cause is not known");
  });

  it("says nothing for a green main, and fails the poll when the forge does not answer", async () => {
    const green = await poll(forge({ main: [{ id: 7, sha: sha(7) }] }));
    expect(green).toEqual({ code: 0, err: "", items: [] });
    const silent = await poll([
      { match: ["api"], stderr: "HTTP 502", exitCode: 1 },
    ]);
    expect(silent.code).toBe(1);
    expect(silent.err).toMatch(/^main: .*HTTP 502/);
  });

  it("AC3: starts nothing for a run that was cancelled before it began", async () => {
    const r = await poll(
      forge({
        main: [
          { id: 8, sha: sha(8), dropped: true },
          { id: 7, sha: sha(7) },
        ],
      }),
    );
    expect(r).toEqual({ code: 0, err: "", items: [] });
  });

  it("lists nothing and says why on a machine without the forge's program", async () => {
    const r = await poll([], false);
    expect(r.code).toBe(0);
    expect(r.items).toEqual([]);
    expect(r.err).toContain("the GitHub CLI (gh) is not on the PATH");
  });
});
