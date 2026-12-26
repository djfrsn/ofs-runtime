/**
 * What a task changed in one file, as lines (`GET /api/task/<id>/file-change`): read from a real
 * repository in the place of the task's worktree, between the commits its log names. A forge that
 * is no forge gives the counts the page shows.
 */
import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { updateConfig } from "../../src/registry/config.js";
import * as registryGit from "../../src/registry/git.js";
import { MOST_LINES, MOST_TEXT } from "../../src/ui/server/api/file-change.js";
import type { TaskFileChangeResponse } from "../../src/ui/server/api/file-change-types.js";
import { copyRepo } from "../helpers/repo-template.js";
import { gitIn, personEnv, present } from "../runtime/helpers.js";
import { http } from "./helpers.js";
import { forge, pulled, pushed, type PullHome } from "./pull-home.js";
import {
  bytes,
  commit,
  committed,
  pathOf,
  prepared,
  REPOSITORY,
  useChangedRepo,
} from "./changed-repo.js";

const { pullHome, changed } = useChangedRepo();

/** `count` lines, each with its number: `line 1`, `line 2`, … */
const numbered = (count: number, word = "line") =>
  Array.from({ length: count }, (_, i) => `${word} ${i + 1}\n`).join("");

/** `count` numbers from `first` on. */
const run = (first: number, count: number) =>
  Array.from({ length: count }, (_, i) => first + i);

async function changeOf(
  home: PullHome,
  path: string,
  from?: number,
): Promise<TaskFileChangeResponse> {
  const reply = await http(home.port, pathOf(home, path, from));
  expect(reply.status, reply.body).toBe(200);
  // No folder of this machine is in any answer.
  expect(reply.body).not.toContain(home.dir);
  return JSON.parse(reply.body);
}

/** The answer when it holds lines. */
async function linesOf(home: PullHome, path: string, from?: number) {
  const answer = await changeOf(home, path, from);
  if (answer.state !== "lines") throw new Error(JSON.stringify(answer));
  return answer;
}

const CODE = `export function total(prices) {
  let sum = 0;
  for (const price of prices) {
    sum += price;
  }
  const rounded = Math.round(sum);
  return rounded;
}
`;

describe("the lines a task changed in a file", () => {
  it("have their numbers before and after, and the function they are in", async () => {
    const { home, base, head } = await changed(
      { "src/total.js": CODE },
      {
        "src/total.js": CODE.replace(
          "  return rounded;\n",
          "  log(rounded);\n  return Math.max(rounded, 0);\n",
        ),
      },
    );
    expect(await changeOf(home, "src/total.js")).toEqual({
      state: "lines",
      repository: REPOSITORY,
      path: "src/total.js",
      change: "changed",
      base,
      head,
      added: 2,
      removed: 1,
      places: [
        {
          in: "export function total(prices) {",
          lines: [
            { kind: "same", before: 4, after: 4, text: "    sum += price;" },
            { kind: "same", before: 5, after: 5, text: "  }" },
            {
              kind: "same",
              before: 6,
              after: 6,
              text: "  const rounded = Math.round(sum);",
            },
            { kind: "removed", before: 7, text: "  return rounded;" },
            { kind: "added", after: 7, text: "  log(rounded);" },
            { kind: "added", after: 8, text: "  return Math.max(rounded, 0);" },
            { kind: "same", before: 8, after: 9, text: "}" },
          ],
        },
      ],
    });
  });

  it("are as many as the page counts for the file, also once main was merged and more was committed", async () => {
    const lines = numbered(40);
    const early = await pullHome([], []);
    const repo = join(early.dir, "storefront");
    copyRepo(repo, { "README.md": "# storefront\n", "list.txt": lines });
    const base = gitIn(repo, "rev-parse", "HEAD");
    gitIn(repo, "checkout", "-q", "-b", "target");
    // Main changes the same file at its end; that is not the task's.
    const target = commit(repo, { "list.txt": `${lines}from main\n` });
    gitIn(repo, "checkout", "-q", "-b", "work", base);
    commit(repo, { "list.txt": lines.replace("line 2\n", "two\nand more\n") });
    gitIn(repo, "merge", "-q", "--no-edit", target);
    const head = gitIn(repo, "rev-parse", "HEAD");
    // What the forge counts: against the newest commit of main the branch holds.
    const [added = "", removed = ""] = gitIn(
      repo,
      "diff",
      "--numstat",
      `${target}...${head}`,
    ).split("\t");
    const files = [["list.txt", Number(added), Number(removed)]] as const;
    const home = await pullHome([forge({ commit: head, files })], []);
    mkdirSync(home.workspace, { recursive: true });
    const worktree = join(home.workspace, "storefront");
    renameSync(repo, worktree);
    await home.write([
      prepared(base),
      committed(head),
      {
        type: "deliver.synced",
        payload: {
          visit: 1,
          attempt: 1,
          outcome: "merged",
          base: "main",
          target,
          head,
          fetchMs: 1,
          durationMs: 1,
        },
      },
      pushed(head),
      pulled(head),
    ]);
    const shown = (await home.one()).reading?.changes?.list[0];
    // The page goes on showing the counts of what was pushed.
    const later = commit(worktree, { "list.txt": "all gone\n" });
    await home.write([committed(later)]);
    const change = await linesOf(home, "list.txt");
    expect(change).toMatchObject({ base: target, head, added: 2, removed: 1 });
    expect(shown).toMatchObject({
      path: "list.txt",
      added: change.added,
      removed: change.removed,
    });
    const all = change.places.flatMap((place) => place.lines);
    expect(all.filter((line) => line.kind === "added")).toHaveLength(2);
    expect(all.filter((line) => line.kind === "removed")).toHaveLength(1);
    expect(JSON.stringify(change)).not.toContain("from main");
  });
});

describe("a long change", () => {
  it("comes in parts: each says how many lines and places remain, and together they are the whole", async () => {
    // Three places: two short ones, and one longer than a part.
    const before = numbered(3000);
    const after = before
      .replace("line 5\n", "five\n")
      .replace("line 100\n", "hundred\n")
      .replace("line 2000\n", numbered(900, "new"));
    const { home } = await changed(
      { "long.txt": before },
      { "long.txt": after },
    );
    const first = await linesOf(home, "long.txt");
    expect(first).toMatchObject({ added: 902, removed: 3 });
    const sent = first.places.flatMap((place) => place.lines);
    expect(sent).toHaveLength(MOST_LINES);
    // 8 + 8 + (3 + 1 + 900 + 3) lines in all.
    expect(first.rest).toEqual({
      lines: 923 - MOST_LINES,
      places: 1,
      from: MOST_LINES,
    });
    expect(first.places.some((place) => place.continues)).toBe(false);
    let { rest } = first;
    let parts = 1;
    while (rest !== undefined) {
      const part = await linesOf(home, "long.txt", rest.from);
      expect(part.places[0]?.continues).toBe(true);
      // The counts are of the whole change in every part.
      expect(part).toMatchObject({ added: 902, removed: 3 });
      sent.push(...part.places.flatMap((place) => place.lines));
      ({ rest } = part);
      parts += 1;
    }
    expect(parts).toBe(3);
    expect(sent).toHaveLength(923);
    const numbers = sent.flatMap((line) => line.after ?? []);
    expect(numbers).toEqual([...run(2, 7), ...run(97, 7), ...run(1997, 906)]);
  });

  it("has a line that is very long cut, with how much is left out", async () => {
    const { home } = await changed(
      {},
      { "one.txt": `${"x".repeat(MOST_TEXT + 7)}\n` },
    );
    const { places } = await linesOf(home, "one.txt");
    const line = present(places[0]?.lines[0], "the line");
    expect(line.text).toHaveLength(MOST_TEXT);
    expect(line.more).toBe(7);
  });
});

describe("a read over its limit", () => {
  // How `git` ends a command that wrote too much, and one that took too long.
  const overflow = Object.assign(new Error("stdout too large"), {
    code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER",
  });
  const late = { code: 124, stdout: "", stderr: "git timed out" };
  const why = "This change is too large to be shown here.";

  it.each([
    ["wrote too much", () => Promise.reject(overflow)],
    ["took too long", () => Promise.resolve(late)],
  ])(
    "is said when git %s: with the counts for the lines of the file, without for the list",
    async (_, ends) => {
      const { home, base, head } = await changed(
        { "a.txt": "a\n" },
        { "a.txt": "b\nc\n" },
      );
      const { git } = registryGit;
      const reads = vi.spyOn(registryGit, "git");
      /** Every read is git's own, but for the ones with the option. */
      const over = (option: string) =>
        reads.mockImplementation((cwd, args, ...rest) =>
          args.includes(option) ? ends() : git(cwd, args, ...rest),
        );
      try {
        over("--patch");
        expect(await changeOf(home, "a.txt")).toEqual({
          state: "too-large",
          repository: REPOSITORY,
          path: "a.txt",
          change: "changed",
          base,
          head,
          added: 2,
          removed: 1,
          why,
        });
        over("--numstat");
        expect(await changeOf(home, "a.txt")).toEqual({ state: "gone", why });
      } finally {
        reads.mockRestore();
      }
    },
  );
});

describe("what became of a file", () => {
  it("is said for one that was added, removed or renamed", async () => {
    const text = numbered(20);
    const { home } = await changed(
      {
        "old name.txt": text,
        "gone.txt": "a\nb\n",
        "same.txt": numbered(9, "z"),
      },
      {
        "old name.txt": null,
        "new é.txt": text.replace("line 3\n", "three\n"),
        "gone.txt": null,
        "same.txt": null,
        "moved.txt": numbered(9, "z"),
        "added.txt": "one\n",
        "empty.txt": "",
      },
    );
    expect(await linesOf(home, "added.txt")).toMatchObject({
      change: "added",
      added: 1,
      removed: 0,
      places: [{ lines: [{ kind: "added", after: 1, text: "one" }] }],
    });
    expect(await linesOf(home, "gone.txt")).toMatchObject({
      change: "removed",
      added: 0,
      removed: 2,
    });
    const renamed = await linesOf(home, "new é.txt");
    expect(renamed).toMatchObject({
      change: "renamed",
      from: "old name.txt",
      added: 1,
      removed: 1,
    });
    expect(renamed.places).toHaveLength(1);
    // Nothing in it changed: it says so by having no place.
    expect(await linesOf(home, "moved.txt")).toMatchObject({
      change: "renamed",
      from: "same.txt",
      places: [],
    });
    expect(await linesOf(home, "empty.txt")).toMatchObject({
      change: "added",
      places: [],
    });
  });

  it("is said for a binary file with its sizes, and none of its text", async () => {
    const { home } = await changed(
      { "a.bin": bytes(100), "b.bin": bytes(30) },
      { "a.bin": bytes(250), "b.bin": null, "c.bin": bytes(7) },
    );
    const sizes = async (path: string) => {
      const answer = await changeOf(home, path);
      expect(JSON.stringify(answer)).not.toContain("SECRET");
      expect(answer).not.toHaveProperty("places");
      if (answer.state !== "binary") throw new Error(JSON.stringify(answer));
      return [answer.change, answer.bytes.before, answer.bytes.after];
    };
    expect(await sizes("a.bin")).toEqual(["changed", 100, 250]);
    expect(await sizes("b.bin")).toEqual(["removed", 30, null]);
    expect(await sizes("c.bin")).toEqual(["added", null, 7]);
  });
});

describe("a path that is not among the task's changed files", () => {
  it.each([
    ["a file the task left alone", "first.txt"],
    ["a way out of the repository", "../outside.txt"],
    ["a way out through a folder", "src/../../outside.txt"],
    ["a file inside git's own folder", ".git/config"],
    ["a pattern", "*.txt"],
    ["git's own words for a pattern", ":(glob)**"],
    ["an option", "--output=written.txt"],
    ["nothing", ""],
  ])("gives nothing of it: %s", async (_, path) => {
    const { home, repo } = await changed({}, { "src/a.txt": "a\n" });
    writeFileSync(join(home.workspace, "outside.txt"), "SECRET\n");
    const reply = await http(home.port, pathOf(home, path));
    expect(reply.status).toBe(404);
    expect(JSON.parse(reply.body)).toEqual({
      error: "the task changed no such file",
    });
    expect(existsSync(join(repo, "written.txt"))).toBe(false);
  });

  it("gives nothing for an absolute path or another repository", async () => {
    const { home, repo } = await changed({}, { "a.txt": "a\n" });
    const asked = [
      pathOf(home, join(repo, "a.txt")),
      pathOf(home, "a.txt", 0, "example-org/other"),
      pathOf(home, "a.txt", 0, "../storefront"),
    ];
    for (const path of asked)
      expect((await http(home.port, path)).status, path).toBe(404);
  });

  it("is not read for a page of another site", async () => {
    const { home } = await changed({}, { "a.txt": "a\n" });
    const reply = await http(home.port, pathOf(home, "a.txt"), {
      headers: { "Sec-Fetch-Site": "cross-site" },
    });
    expect(reply.status).toBe(403);
  });
});

describe("a repository that brings its own programs", () => {
  it("has none of them run: no diff program, no text conversion", async () => {
    const { home, repo } = await changed(
      { ".gitattributes": "*.txt diff=own\n", "a.txt": "a\n" },
      { "a.txt": "b\n" },
    );
    const mark = join(home.dir, "ran");
    // git runs these through its own shell, on every system it runs on.
    const program = `echo ran > '${mark.replaceAll("\\", "/")}'; true`;
    /** Whether git, asked as a person asks it, runs the program. */
    const runs = () => {
      gitIn(repo, "diff", "HEAD~1", "HEAD");
      const ran = existsSync(mark);
      rmSync(mark, { force: true });
      return ran;
    };
    for (const setting of [
      "diff.own.textconv",
      "diff.own.command",
      "diff.external",
    ]) {
      gitIn(repo, "config", setting, program);
      expect(runs(), setting).toBe(true);
      const { places } = await linesOf(home, "a.txt");
      expect(places[0]?.lines).toEqual([
        { kind: "removed", before: 1, text: "a" },
        { kind: "added", after: 1, text: "b" },
      ]);
      expect(existsSync(mark), setting).toBe(false);
    }
  });
});

describe("a change whose commits are not on this machine", () => {
  it("is said to be gone, with the worktree gone and with commits git does not have", async () => {
    const { home, repo } = await changed({}, { "a.txt": "a\n" });
    const away = join(home.dir, "away");
    renameSync(repo, away);
    const gone = await changeOf(home, "a.txt");
    expect(gone).toEqual({
      state: "gone",
      why: "The commits of this change are not on this machine any more, so its lines cannot be shown.",
    });
    renameSync(away, repo);
    await home.write([committed("1f".repeat(20))]);
    expect(await changeOf(home, "a.txt")).toEqual(gone);
  });

  it("is read from the person's checkout when that still has them", async () => {
    const { home, repo } = await changed({}, { "a.txt": "a\n" });
    const checkout = join(home.dir, "checkout");
    renameSync(repo, checkout);
    updateConfig(personEnv({ OFS_HOME: join(home.dir, "home") }), (config) => {
      config.checkouts[REPOSITORY] = checkout;
    });
    expect(await linesOf(home, "a.txt")).toMatchObject({ added: 1 });
  });

  it("is said to have no beginning for an old task, whose log has its commits and not its workspace", async () => {
    const home = await pullHome([], []);
    const old = committed("1f".repeat(20));
    if (old.type !== "workspace.committed") throw new Error(old.type);
    await home.write([
      { ...old, payload: { ...old.payload, paths: ["a.txt"] } },
    ]);
    expect(await changeOf(home, "a.txt")).toEqual({
      state: "gone",
      why: "The task's log does not say which commit its work began from, so its lines cannot be shown.",
    });
    // One that no commit lists is still none of the task's.
    for (const path of [
      pathOf(home, "b.txt"),
      pathOf(home, "a.txt", 0, "example-org/other"),
    ])
      expect((await http(home.port, path)).status, path).toBe(404);
  });

  it("is no file of a task that has committed nothing", async () => {
    const home = await pullHome([], []);
    expect((await http(home.port, pathOf(home, "a.txt"))).status).toBe(404);
  });
});
