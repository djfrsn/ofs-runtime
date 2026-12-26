// @module-tag protection
/**
 * That no note of a moved branch can move a base (`factory/land/direct.mjs`, docs/delivery.md,
 * "Landing on the factory's own check"): what a direct landing does with the notes it finds.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import {
  branchOf,
  noted,
  pullOf,
  reads,
  stands,
  watchUpdates,
  WRITES,
} from "./direct-merged-setup.js";
import { git, it, type Landing } from "./direct-repos.js";

/** Leaves the note of a move of `branch` from `was` to `commit`, as a stopped landing would. */
function leaveNote(
  at: Landing,
  move: { branch: string; was: string; commit: string } & {
    base?: string;
    remote?: string;
  },
) {
  const folder = join(dirname(at.slot), "moved");
  const head = "c".repeat(40);
  mkdirSync(folder, { recursive: true });
  const note = { task: "t-a", head, remote: "origin", base: "main", ...move };
  writeFileSync(join(folder, `${head}.json`), JSON.stringify(note));
}

/** `main` one commit on, and `side` where it was: what following a crafted note would undo. */
function advanced(at: Landing) {
  const was = at.tip();
  git(at.origin, "branch", "side", was);
  at.putOnBase(at.task("other", { "other.txt": "o\n" }));
  return { was, commit: at.tip() };
}

/** The base has moved on, so the landing runs a check. */
const CHECKED = { LAND_CHECK: "node --version" };

describe("a note of a moved branch", BESIDE, () => {
  it("is refused when it names the base", async ({ at }) => {
    const { was } = advanced(at);
    // The landing's base is not the default branch here, and the note says another base.
    git(at.origin, "branch", "release", at.tip());
    const commit = at.tip();
    leaveNote(at, { branch: "release", was, commit, base: "side" });
    const { land } = pullOf(at, [stands("MERGED")]);
    const updates = watchUpdates(at.origin);

    const ran = await land({ ...CHECKED, LAND_BASE: "release" });

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ran.outputs?.note).toContain("a note to put release back was");
    const moves = updates().filter(([name]) => name === "release");
    expect(moves).toEqual([["release", commit, branchOf(at, "release")]]);
    expect(noted(at)).toEqual([]);
  });

  it("is refused when it names the default branch, whatever the landing's base", async ({
    at,
  }) => {
    const { was, commit } = advanced(at);
    git(at.origin, "branch", "release", commit);
    leaveNote(at, { branch: "main", was, commit, base: "side" });
    const { land } = pullOf(at, [stands("MERGED")]);

    const ran = await land({ ...CHECKED, LAND_BASE: "release" });

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(ran.outputs?.note).toContain("a note to put main back was");
    expect(at.tip()).toBe(commit);
    expect(noted(at)).toEqual([]);
  });

  it("is not followed when its remote is not the landing's own", async ({
    at,
  }) => {
    const { was, commit } = advanced(at);
    git(at.origin, "branch", "theirs", commit);
    // The same repository under another name: a push there would show.
    leaveNote(at, {
      branch: "theirs",
      was,
      commit,
      base: "side",
      remote: at.origin,
    });
    const { land } = pullOf(at, [stands("MERGED")]);

    const ran = await land(CHECKED);

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(branchOf(at, "theirs")).toBe(commit);
    // It is left to a landing on that remote.
    expect(noted(at)).toHaveLength(1);
  });

  it("puts the branch back also when its base is gone from the remote", async ({
    at,
  }) => {
    const { was, commit } = advanced(at);
    git(at.origin, "branch", "theirs", commit);
    leaveNote(at, { branch: "theirs", was, commit, base: "gone" });
    const { land } = pullOf(at, [stands("MERGED")]);

    const ran = await land(CHECKED);

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(branchOf(at, "theirs")).toBe(was);
    expect(noted(at)).toEqual([]);
  });

  it("is never written for a pull request whose branch is the default branch", async ({
    at,
  }) => {
    const before = at.tip();
    git(at.origin, "branch", "release", before);
    const { gh, land } = pullOf(at, []);
    gh.script([reads("main"), ...WRITES]);

    const ran = await land({ LAND_BASE: "release" });

    expect(ran.outputs?.result, ran.err).toBe("merged");
    expect(at.tip()).toBe(before);
    expect(branchOf(at, "release")).not.toBe(before);
    expect(noted(at)).toEqual([]);
  });
});
