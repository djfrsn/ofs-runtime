/**
 * The command of the automation `self-healing` (`factory/poll/main.mjs`), run as the program a poll
 * runs, with a fake `gh`: a red target branch is one item, anything else is none.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rulesPath } from "../../factory/poll/main.mjs";
import { pollItems } from "../../src/runtime/poll-items.js";
import { fakeGh, type GhReply } from "../helpers/fake-gh.js";
import {
  type Landed,
  mainIs,
  type Reported,
  requires,
  runOf,
} from "./mend-forge.js";

const SCRIPT = fileURLToPath(
  new URL("../../factory/poll/main.mjs", import.meta.url),
);
const HEAD = "a".repeat(40);

let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ofs-main-poll-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function poll(replies: GhReply[], found = true) {
  const gh = fakeGh(dir, replies, { found });
  const ran = spawnSync(process.execPath, [SCRIPT], {
    encoding: "utf8",
    env: { ...process.env, ...gh.env },
  });
  return { code: ran.status, err: ran.stderr, ...pollItems(ran.stdout) };
}

/** A green commit, with `checks` on the newest one, on top of it. */
const head = (checks: Reported[]) =>
  mainIs([
    { oid: HEAD, checks },
    { oid: "9".repeat(40), checks: [{}] },
  ]);

describe("factory/poll/main.mjs", () => {
  it("lists one item for a red commit, with its key, ticket, facts and criteria", () => {
    const r = poll([
      requires(["test", "test-windows"]),
      head([
        { name: "test-windows", how: "FAILURE" },
        { name: "test", how: "FAILURE" },
        // Not required: whatever it says, the target is not red for it.
        { name: "browser", how: "FAILURE" },
      ]),
    ]);

    expect(r.code, r.err).toBe(0);
    expect(r.problem).toBeUndefined();
    expect(r.items).toHaveLength(1);
    const [item] = r.items;
    expect(item?.key).toBe(`${HEAD}:test`);
    expect(item?.ticket).toBe("X-heal-test");
    expect(item?.request).toContain(
      "The required check `test` failed on main (failed as well: test-windows).",
    );
    expect(item?.request).toContain(`Commit: ${HEAD}, "Change the greeting"`);
    // Without criteria this factory would start the task at `criteria` and not at `mend`.
    expect(item?.criteria).toHaveLength(2);
  });

  it.each<[string, Reported[]]>([
    ["the check passed", [{}]],
    ["the check is running", [{ running: true }]],
    [
      "the failed check is running again",
      [
        { how: "FAILURE" },
        { running: true, startedAt: "2026-01-01T01:00:00Z" },
      ],
    ],
    [
      "it passed when it ran again",
      [{ startedAt: "2026-01-01T01:00:00Z" }, { how: "FAILURE" }],
    ],
    ["nothing was reported", []],
    [
      "a job the required check waits for is running",
      [{ name: "linux-tests", running: true }],
    ],
    ["only another check failed", [{}, { name: "browser", how: "FAILURE" }]],
  ])("lists nothing when %s", (_, checks) => {
    const r = poll([requires(), head(checks)]);
    expect(r).toEqual({ code: 0, err: "", items: [] });
  });

  it.each<[string, Reported[], string, string]>([
    [
      "a part of its run that is not required still goes",
      [
        { how: "FAILURE", runGoesOn: true },
        { name: "browser", running: true },
      ],
      "test",
      "failed on main.",
    ],
    [
      "another required check still goes",
      [
        { name: "test-windows", how: "FAILURE", runGoesOn: true },
        { running: true, runGoesOn: true },
      ],
      "test-windows",
      "failed on main.",
    ],
    [
      // The key of the case before: the check that fails later starts no second task.
      "the other required check has failed after it",
      [
        { name: "test-windows", how: "FAILURE" },
        { how: "FAILURE", completedAt: "2026-01-01T00:15:00Z" },
      ],
      "test-windows",
      "(failed as well: test)",
    ],
  ])(
    "lists a commit whose required check failed while %s",
    (_, checks, check, says) => {
      const r = poll([requires(["test", "test-windows"]), head(checks)]);
      expect(r.code, r.err).toBe(0);
      expect(r.items.map((item) => item.key)).toEqual([`${HEAD}:${check}`]);
      expect(r.items[0]?.request).toContain(says);
    },
  );

  it("lists nothing while the run of the failed check goes on a second time, for its mend task", () => {
    const checks = head([{ how: "FAILURE", runGoesOn: true }]);
    expect(poll([requires(), checks, runOf(HEAD, 1)]).items).toHaveLength(1);
    expect(poll([requires(), checks, runOf(HEAD, 2)])).toEqual({
      code: 0,
      err: "",
      items: [],
    });
  });

  it("lists nothing and does not fail without gh, or without a sign-in", () => {
    const none = poll([], false);
    expect(none).toMatchObject({ code: 0, items: [] });
    expect(none.err).toContain("gh) is not on the PATH");
    const out = poll([
      {
        match: ["api"],
        stderr: "To get started, please run: gh auth login\n",
        exitCode: 4,
      },
    ]);
    expect(out).toMatchObject({ code: 0, items: [] });
    expect(out.err).toContain("not signed in");
  });

  it("fails the poll when the forge was asked and did not answer", () => {
    const r = poll([
      {
        match: ["api", rulesPath("main")],
        stderr: "gh: Server Error (HTTP 502)\n",
        exitCode: 1,
      },
    ]);
    expect(r).toMatchObject({ code: 1, items: [] });
    expect(r.err).toContain("HTTP 502");
  });
});

/** A commit whose id is one letter over and over; without a date, one from before any check ended. */
const at = (
  name: string,
  checks: Reported[],
  committedDate = "2026-01-01T00:00:00Z",
): Landed => ({ oid: name.repeat(40), checks, committedDate });

describe("factory/poll/main.mjs, when changes land faster than checks end", () => {
  const RED: Reported[] = [{ how: "FAILURE" }];
  const RUNNING: Reported[] = [{ running: true }];
  const G: Landed = { oid: "9".repeat(40), checks: [{}] };
  /** A commit made after the checks of the others had ended. */
  const LATER = "2026-01-01T00:20:00Z";

  /** The commits the watch lists an item for, with main as given, newest first. */
  function listed(commits: Landed[]): string[] {
    const r = poll([requires(), mainIs(commits)]);
    expect(r.code, r.err).toBe(0);
    expect(r.err).toBe("");
    for (const item of r.items) {
      const [oid = ""] = item.key.split(":");
      expect(item.request).toContain(`Commit: ${oid},`);
      expect(item.ticket).toBe("X-heal-test");
    }
    return r.items.map((item) => item.key.charAt(0));
  }

  it.each<[string, Landed[], string[]]>([
    [
      "a red commit under newer ones that still run",
      [at("c", RUNNING), at("b", []), at("a", RED), G],
      ["a"],
    ],
    [
      "nothing for a green one under newer ones that still run",
      [at("c", RUNNING), G, at("a", RED)],
      [],
    ],
    [
      "the first red one, when those that landed on it end red as well",
      [at("c", RED), at("b", RED), at("a", RED), G],
      ["a"],
    ],
    [
      "the same one, while the change that mends it is being checked",
      [at("d", RUNNING, LATER), at("c", RED), at("a", RED), G],
      ["a"],
    ],
    [
      "nothing, while the first red one runs again for its mend task",
      [at("c", RED), at("a", RUNNING), G],
      [],
    ],
    [
      "the next one, when the first passed as it ran again",
      [at("c", RED), at("b", RED), at("a", [{}]), G],
      ["b"],
    ],
    [
      "nothing, once the change that mends it is green",
      [at("d", [{}], LATER), at("c", RED), at("a", RED), G],
      [],
    ],
    [
      "the mending change itself, when it ends red: something is left to mend",
      [at("d", RED, LATER), at("c", RED), at("a", RED), G],
      ["d"],
    ],
    [
      "that one still, when what landed on it before its checks ended is red",
      [
        at("e", RED, "2026-01-01T00:25:00Z"),
        at(
          "d",
          [{ how: "FAILURE", completedAt: "2026-01-01T00:30:00Z" }],
          LATER,
        ),
        at("a", RED),
        G,
      ],
      ["d"],
    ],
    [
      "the first red one still, while a newer one is red and the first's other checks go on",
      [
        at("c", RED, LATER),
        at("a", [
          { how: "FAILURE", runGoesOn: true },
          { name: "browser", running: true },
        ]),
        G,
      ],
      ["a"],
    ],
    [
      "a red one past a commit no check was run on",
      [at("c", []), at("a", RED), at("b", []), G],
      ["a"],
    ],
    [
      "the oldest red one it can see, when no green one is within its bound",
      [at("c", RED), at("a", RED)],
      ["a"],
    ],
    [
      "nothing for a red one beside main's own line",
      [{ ...at("c", RUNNING), parent: G.oid }, at("a", RED), G],
      [],
    ],
  ])("lists %s", (_, commits, keys) => {
    expect(listed(commits)).toEqual(keys);
  });

  it("keeps the first red one when another landed between its failure and the end of its last check", () => {
    const other = { name: "test-windows" };
    const last = { ...other, completedAt: "2026-01-01T00:30:00Z" };
    const r = poll([
      requires(["test", "test-windows"]),
      mainIs([
        at("c", [...RED, other], LATER),
        at("a", [...RED, last]),
        at("9", [{}, other]),
      ]),
    ]);
    expect(
      r.items.map((item) => item.key),
      r.err,
    ).toEqual([`${"a".repeat(40)}:test`]);
  });

  it("lists nothing and says so when no commit it can see has ended checks", () => {
    const r = poll([requires(), mainIs([at("b", RUNNING), at("a", RUNNING)])]);
    expect(r).toMatchObject({ code: 0, items: [] });
    expect(r.err).toContain("no required check has ended on the newest 2");
  });
});
