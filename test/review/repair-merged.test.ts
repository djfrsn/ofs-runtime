/**
 * The repair diff of a task that merged its target branch between two reviews: the target's
 * files are not the repair (decision 423).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { gitDiff, type TaskDiff } from "../../src/review/diff.js";
import { repairDiff } from "../../src/review/repair.js";
import { gitIn, makeRepo, useTemp } from "../runtime/helpers.js";

const temp = useTemp();

describe("the repair of a task that merged its target", () => {
  const setup = async (own: number) => {
    const repo = makeRepo(
      join(temp("repo"), "app"),
      "git@github.com:example/app.git",
    );
    const commit = (files: Record<string, string>, message: string): string => {
      for (const [file, text] of Object.entries(files))
        writeFileSync(join(repo, file), text);
      gitIn(repo, "add", "-A");
      gitIn(repo, "commit", "-q", "-m", message);
      return gitIn(repo, "rev-parse", "HEAD");
    };
    const main = gitIn(repo, "rev-parse", "--abbrev-ref", "HEAD");
    gitIn(repo, "checkout", "-q", "-b", "task");
    const files = Object.fromEntries(
      Array.from({ length: own }, (_, i) => [`own${i}.txt`, "first\n"]),
    );
    const reviewed = commit(files, "the task's change");
    gitIn(repo, "checkout", "-q", main);
    const target = commit({ "theirs.txt": "theirs\n" }, "the target moves");
    gitIn(repo, "checkout", "-q", "task");
    gitIn(repo, "merge", "-q", "--no-edit", main);
    const head = commit({ "own0.txt": "repaired\n" }, "the repair");
    // The whole change is now read from the target the task merged.
    const diff: TaskDiff = {
      available: true,
      repos: [
        {
          repository: null,
          base: target,
          head,
          ...(await gitDiff(repo, target, head)),
        },
      ],
    };
    return repairDiff({
      workspace: { cwd: repo, git: true },
      diff,
      since: reviewed,
      review: 1,
      maxBytes: 60_000,
    });
  };

  it("shows the task's own files and leaves out what the target brought", async () => {
    const repair = await setup(2);
    expect(repair.diff?.text).toContain("+repaired");
    expect(repair.diff?.text).not.toContain("theirs.txt");
  });

  it("is not shown when the task's own change has too many files to name", async () => {
    const repair = await setup(201);
    expect(repair.diff).toBeUndefined();
    expect(repair.unavailable).toContain(
      "merged its target branch since that review",
    );
  });
});
