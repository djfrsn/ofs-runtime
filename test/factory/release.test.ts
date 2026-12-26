// @module-tag data
/**
 * What `factory/release/release.mjs` makes of a tested commit, against a local bare repository: the
 * commit, the number, the notes, and what a run that was cut off leaves to the next. The way from the
 * forge's runs to it is in `test/runtime/own-factory-releases.test.ts`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkOnlyVersion,
  NOTES,
  withVersion,
} from "../../factory/release/release.mjs";
import { git, refsOf } from "../helpers/delivery.js";
import { fakeGh } from "../helpers/fake-gh.js";
import { commitAgain, refOf } from "../helpers/repo-again.js";
import { useTemp } from "../runtime/helpers.js";
import { until } from "./direct-repos.js";
import { releaseRepos, VERSION_FILES } from "./release-setup.js";

const temp = useTemp();
const repos = () => releaseRepos(temp("release"));

/** A plan with one group; `more` is what stands beside the tasks. */
const planOf = (tasks: string, more = "") => `
plan: search
goal: Search that finds things
groups:
- group: index
  tasks:
${tasks}
releases:
- needs: [index]
  when: tested
  raises: middle
${more}`;
const TASK_A = "  - key: X-a\n    title: Build the index";
const TASK_B = "  - key: X-b\n    title: Swap the index";

describe("the commit of a release", () => {
  it("AC1, AC3, AC7: holds the tested commit with another version, tagged, with its notes in a file and nothing on main", async () => {
    const at = repos();
    at.land("Greet louder (#11)", { "a.txt": "a\n" });
    const tested = at.land("Greet again (#12)", { "b.txt": "b\n" });
    const after = at.land("Too late (#13)", { "c.txt": "c\n" });

    expect(await at.release(tested)).toEqual({
      result: "released",
      version: "v0.3.1",
      commit: tested,
    });
    expect(at.tags()).toEqual(["v0.3.0", "v0.3.1"]);
    expect(at.parent("v0.3.1")).toBe(tested);
    expect(refOf(at.remote, "refs/heads/main")).toBe(after);

    // As a person compares the two: the version is the whole difference.
    const lines = git(at.remote, "diff", "-U0", tested, "v0.3.1")
      .split("\n")
      .filter((line) => /^[-+][^-+]/.test(line));
    const [, before = ""] =
      /"version": "(.+)"/.exec(VERSION_FILES["package.json"] ?? "") ?? [];
    const removed = lines.filter((line) => line.startsWith("-"));
    const added = lines.filter((line) => line.startsWith("+"));
    expect(removed).toHaveLength(5);
    expect(
      removed.map((line) => line.slice(1).replace(before, "0.3.1")),
    ).toEqual(added.map((line) => line.slice(1)));
    expect(
      git(at.remote, "diff", "--name-only", tested, "v0.3.1").split("\n"),
    ).toEqual(Object.keys(VERSION_FILES).toSorted());

    const notes = readFileSync(join(at.work, NOTES), "utf8");
    expect(notes).toContain("# v0.3.1\n");
    expect(notes).toContain("- Greet louder (#11)\n- Greet again (#12)");
    expect(notes).not.toContain("Too late");
    expect(notes).toContain(at.notes("v0.3.1"));
  });

  it("AC3: is refused when it changes anything but the version", () => {
    const at = repos();
    const { work } = at;
    const base = refOf(work);
    const child = (files: Record<string, string>) => {
      git(work, "reset", "-q", "--hard", base);
      return commitAgain(work, files, "a release");
    };
    const next = Object.fromEntries(
      Object.entries(VERSION_FILES).map(([path, text]) => [
        path,
        withVersion(path, text, "0.3.1"),
      ]),
    );
    const check = (commit: string) => () =>
      checkOnlyVersion(work, base, commit, "0.3.1");
    expect(check(child(next))).not.toThrow();
    expect(check(child({ ...next, "a.txt": "a\n" }))).toThrow("changes a.txt");
    const readme = `${next["README.md"]}More.\n`;
    expect(check(child({ ...next, "README.md": readme }))).toThrow(
      "more than the version in README.md",
    );
    child({ "a.txt": "a\n" });
    expect(check(commitAgain(work, next, "on another"))).toThrow(
      "does not stand on",
    );
  });
});

describe("the number of a release", () => {
  it("AC4: raises the last number for a release with nothing special in it", async () => {
    const at = repos();
    await at.release(at.land("One (#1)"));
    await at.release(at.land("Two (#2)"));
    expect(at.tags()).toEqual(["v0.3.0", "v0.3.1", "v0.3.2"]);
    // The second one's notes begin where the first ended.
    expect(at.notes("v0.3.2")).not.toContain("One (#1)");
  });

  it("AC4: raises the middle number once, for the release that first holds all an entry needs", async () => {
    const at = repos();
    at.plan({ "1.yaml": planOf(`${TASK_A}\n${TASK_B}`) });
    await at.release(at.land("Build it (#1)\n\nTicket: X-a"));
    const second = at.land("Swap it (#2)\n\nTicket: X-b");
    const third = at.land("Mend it (#3)");
    await at.release(second);
    // A task that joins the group waits for the next entry, and so does its landing.
    at.plan({
      "1.yaml": planOf(`${TASK_A}\n${TASK_B}\n  - key: X-c\n    title: Later`),
    });
    await at.release(third);
    await at.release(at.land("Later (#4)\n\nTicket: X-c"));
    expect(at.tags()).toEqual([
      "v0.3.0",
      "v0.3.1",
      "v0.4.0",
      "v0.4.1",
      "v0.4.2",
    ]);
    const notes = at.notes("v0.4.0");
    expect(notes).toContain("- Finished: Search that finds things");
    expect(notes).toContain("- Swap the index (#2)");
    expect(notes).toContain("Plan-Entry: search/index");

    const again = "- needs: [index]\n  when: tested\n  raises: middle\n";
    at.plan({ "1.yaml": planOf(TASK_A, again) });
    await at.release(at.land("More (#5)"));
    expect(at.tags().at(-1)).toBe("v0.5.0");
  });

  it("AC4: counts what is done or dropped in the file, and with `when: merged` what is on main alone", async () => {
    const at = repos();
    const first = at.land("One (#1)");
    const second = at.land("Two (#2)\n\nTicket: X-a");
    const marked = `${TASK_B}\n    done: true\n  - key: X-c\n    title: Not this\n    dropped: true`;
    const plan = planOf(`${TASK_A}\n${marked}`);
    at.plan({ "1.yaml": plan });
    await at.release(first);
    expect(at.tags().at(-1)).toBe("v0.3.1");
    at.plan({ "1.yaml": plan.replace("when: tested", "when: merged") });
    at.land("Three (#3)");
    await at.release(second);
    expect(at.tags().at(-1)).toBe("v0.4.0");
  });

  it("AC4, AC5: raises the middle number for a change that says what people do, and the notes repeat it", async () => {
    const at = repos();
    const text =
      "Write `role: implementer` in place of `role: worker`.\n\nThen run `ofs validate`.";
    const asks = at.land("Rename a role (#1)", {
      "docs/upgrading/role.md": `${text}\n`,
    });
    const next = at.land("Mend it (#2)");
    await at.release(asks);
    const notes = at.notes("v0.4.0");
    expect(notes).toContain(
      "## What to do\n\n- Write `role: implementer` in place of `role: worker`.\n  \n  Then run `ofs validate`.",
    );
    await at.release(next);
    expect(at.tags().at(-1)).toBe("v0.4.1");
    expect(at.notes("v0.4.1")).toContain("## What to do\n\nNothing.");
  });

  it("leaves the first number to a person", async () => {
    const at = repos();
    const commit = at.land("One (#1)");
    await expect(at.release(commit, "0.3.0")).rejects.toThrow("no version");
    await at.release(commit, "1.0.0");
    await at.release(at.land("Two (#2)"));
    expect(at.tags()).toEqual(["v0.3.0", "v1.0.0", "v1.0.1"]);
  });
});

const PAGE = "https://github.com/example/demo-app/releases/tag/v0.3.1";
const NO_PAGE = {
  match: ["release", "view"],
  stderr: "release not found",
  exitCode: 1,
};

describe("a release that was cut off", () => {
  it("AC6: goes on after the tag, and ends as one tag with its page", async () => {
    const at = repos();
    at.on(at.land("One (#1)"));
    at.onGitHub();
    const over = join(temp("over"), "over");
    const gh = fakeGh(temp("gh"), [
      NO_PAGE,
      { match: ["release", "create"], until: over, exitCode: 1 },
    ]);
    const cut = at.start(gh.env);
    await until(() => gh.calls().length === 2, "the call for the page");
    const ended = new Promise((done) => cut.on("close", done));
    cut.kill("SIGKILL");
    await ended;
    // The call it had made ends too, and made no page.
    writeFileSync(over, "");
    const refs = refsOf(at.remote);
    expect(at.tags()).toEqual(["v0.3.0", "v0.3.1"]);

    gh.script([NO_PAGE, { match: ["release", "create"], stdout: `${PAGE}\n` }]);
    const again = at.run(gh.env);
    expect(again, again.err).toMatchObject({ code: 0 });
    expect(JSON.parse(again.out)).toMatchObject({
      version: "v0.3.1",
      page: PAGE,
    });
    const [, made] = gh.calls().slice(-2);
    expect(made?.args).toEqual(
      expect.arrayContaining(["v0.3.1", "--verify-tag"]),
    );

    // Tried once more, it finds both and makes neither.
    gh.script([
      { match: ["release", "view"], stdout: JSON.stringify({ url: PAGE }) },
    ]);
    expect(at.run(gh.env).code).toBe(0);
    expect(refsOf(at.remote)).toEqual(refs);
  });

  it("AC6: leaves nothing when the remote does not take the tag, and is run again", () => {
    const at = repos();
    at.on(at.land("One (#1)"));
    const before = refsOf(at.remote);
    git(at.remote, "config", "receive.maxInputSize", "1");
    const refused = at.run();
    expect(refused.code, refused.err).toBe(75);
    expect(refsOf(at.remote)).toEqual(before);
    expect(existsSync(join(at.work, NOTES))).toBe(false);
    git(at.remote, "config", "--unset", "receive.maxInputSize");
    expect(at.run().code).toBe(0);
    expect(at.tags()).toEqual(["v0.3.0", "v0.3.1"]);
  });

  it("AC2: releases no commit that a newer release holds", async () => {
    const at = repos();
    const failed = at.land("Broken (#1)");
    await at.release(at.land("Mended (#2)"));
    expect(await at.release(failed)).toMatchObject({ result: "nothing" });
    writeFileSync(join(at.work, "a.txt"), "a\n");
    git(at.work, "add", ".");
    git(at.work, "commit", "-q", "-m", "never landed");
    expect(at.run().out).toContain("main does not hold");
    expect(at.tags()).toEqual(["v0.3.0", "v0.3.1"]);
  });
});
