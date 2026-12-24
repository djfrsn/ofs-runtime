/**
 * The command of the automation `main-red` (`factory/poll/main.mjs`), run as the program a poll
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
import { commitAt, type Reported, requires } from "./mend-forge.js";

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

const head = (checks: Reported[]) => commitAt("refs/heads/main", checks, HEAD);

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
    expect(item?.ticket).toBe(`RED-${"a".repeat(12)}`);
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
      "the failed check's run has not ended",
      [{ how: "FAILURE", runGoesOn: true }],
    ],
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
    ["only another check failed", [{}, { name: "browser", how: "FAILURE" }]],
  ])("lists nothing when %s", (_, checks) => {
    const r = poll([requires(), head(checks)]);
    expect(r).toEqual({ code: 0, err: "", items: [] });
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
