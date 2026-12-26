// @module-tag protection
/**
 * What a person reads when a git command of a landing fails: the sentence with what to do, and
 * behind it the first line of git's own error (`gitSaid` of `factory/land/direct.mjs`).
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitSaid } from "../../factory/land/direct.mjs";
import { git, it as landing } from "./direct-repos.js";
import { it as mending } from "./mend-setup.js";

/** Puts a worktree on a branch without a commit, so git cannot name its commit. */
const unborn = (tree: string) =>
  git(tree, "symbolic-ref", "HEAD", "refs/heads/never-made");

describe("a git command that fails", () => {
  landing("is named by the landing with git's own words", async ({ at }) => {
    const tree = at.task("one", { "a.txt": "a\n" });
    unborn(tree);
    const ran = await at.run(tree, { LAND_CHECK: "exit 0" });
    expect(ran.code).toBe(1);
    expect(ran.err).toMatch(
      /^direct: git could not read the task's branch; run ofs retry; git said: fatal: \S.*\n$/,
    );
  });

  landing(
    "is told in the reason of a push that fails without a word of the remote",
    async ({ at }) => {
      const tree = at.task("one", { "a.txt": "a\n" });
      git(at.work, "config", "remote.origin.pushurl", join(at.dir, "nowhere"));
      const ran = await at.run(tree, { LAND_CHECK: "" });
      expect(ran.outputs?.result, ran.err).toBe("failed");
      expect(ran.outputs?.reason).toMatch(
        /refused the push to main.* Git said: fatal: \S.*nowhere/,
      );
    },
  );

  mending("is named by the mending with git's own words", async ({ m }) => {
    // A setting that git reads only when it writes the files of a worktree.
    const ran = await m.run(m.broken(), {
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "checkout.workers",
      GIT_CONFIG_VALUE_0: "many",
    });
    expect(ran.code).toBe(1);
    expect(ran.err).toMatch(
      /^mend: git could not make a scratch worktree; run ofs retry; git said: fatal: \S.*\n$/,
    );
  });
});

const said = (err: string) => gitSaid({ err });

describe("git's own words", () => {
  it("are nothing when git printed nothing", () => {
    expect(said("")).toBe("");
    expect(said("\n \n")).toBe("");
  });

  it("are the first line of its error, before a warning or a hint", () => {
    expect(said("warning: a\nhint: b\nfatal: c\nd")).toBe(
      "; git said: fatal: c",
    );
    expect(said("the hook says no\nmore")).toBe("; git said: the hook says no");
  });

  it("hold no control character and no sign-in, and end after 200 characters", () => {
    expect(said("fatal: no\u0007 \u001Bway")).toBe("; git said: fatal: no way");
    expect(said("fatal: https://me:secret@example.com/x")).toBe(
      "; git said: fatal: https://example.com/x",
    );
    expect(said(`fatal: ${"x".repeat(400)}`)).toHaveLength(
      "; git said: ".length + 200,
    );
  });
});
