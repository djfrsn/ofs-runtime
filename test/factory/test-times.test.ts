// @module-tag ordinary
/** The automation `test-times`: its command and that of its stage (`factory/checking/times.mjs`), with a fake `gh`. */
import { execFile } from "node:child_process";
import { existsSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { unknownShare } from "../../factory/checking/times.mjs";
import { git } from "../helpers/delivery.js";
import { type GhReply, fakeGh } from "../helpers/fake-gh.js";
import { copyRepo } from "../helpers/repo-template.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const REPOSITORY = fileURLToPath(new URL("../..", import.meta.url));
const SCRIPT = join(REPOSITORY, "factory", "checking", "times.mjs");
const LINUX = "/home/runner/work/ofs-runtime/ofs-runtime";
const WINDOWS = "D:/a/ofs-runtime/ofs-runtime";

/** What each suite is kept as, one file of it, and where its report says it ran. */
const SUITES = {
  "gate-linux": ["test/weights/linux.json", "test/a.test.ts", LINUX],
  "gate-windows": ["test/weights/windows.json", "test/a.test.ts", WINDOWS],
  "app-linux": ["test/weights/app-linux.json", "app/src/a.test.ts", LINUX],
  "app-windows": [
    "test/weights/app-windows.json",
    "app/src/a.test.ts",
    WINDOWS,
  ],
  browser: ["test/browser/weights.json", "test/browser/a.test.ts", LINUX],
} as const;

const GREEN: GhReply[] = [
  { match: ["run", "list"], stdout: '[{"databaseId":7}]' },
  ...Object.entries(SUITES).map(([suite, [, file, root]]) => ({
    match:
      `run download 7 -R gigabrain-os/ofs-runtime --pattern vitest-report-${suite}-*`.split(
        " ",
      ),
    download: {
      name: "vitest-report.json",
      text: JSON.stringify({
        testResults: [
          {
            name: `${root}/${file}`,
            startTime: 1,
            endTime: 7001,
            assertionResults: [{ status: "passed" }],
          },
        ],
      }),
    },
  })),
];

/** Runs the command in `cwd` with a `gh` that gives `replies`. */
async function command(what: string, replies: GhReply[], cwd: string) {
  const { env } = fakeGh(temp("gh"), replies);
  const out = join(temp("out"), "outputs.json");
  return new Promise<{
    code: unknown;
    out: string;
    err: string;
    said: unknown;
  }>((done) => {
    const child = execFile(
      process.execPath,
      [SCRIPT, what],
      { cwd, env: { ...process.env, ...env, OFS_OUTPUTS_FILE: out } },
      (_, text, err) =>
        done({
          code: child.exitCode,
          out: text,
          err,
          // A command that failed wrote none.
          said: existsSync(out)
            ? JSON.parse(readFileSync(out, "utf8"))
            : undefined,
        }),
    );
  });
}

/** A repository with the files of `SUITES`, each suite's time of its file written as one second. */
function repository() {
  const held = Object.values(SUITES).flatMap(([weights, file]) => [
    [file, ""],
    [weights, JSON.stringify({ [file]: 1 })],
  ]);
  const repo = copyRepo(
    temp("repo"),
    Object.fromEntries([...held, [".gitignore", "quality\nnode_modules\n"]]),
  );
  // The stage commits as the user of the repository, and a runner of the forge has none.
  git(repo, "config", "user.name", "ofs-test");
  git(repo, "config", "user.email", "ofs-test@example.invalid");
  // The stage runs the repository's own `quality/time.ts`.
  symlinkSync(join(REPOSITORY, "quality"), join(repo, "quality"), "junction");
  return repo;
}

it("says what part of a suite's time is in files without a recorded one", () => {
  const spans = [
    { name: "a", seconds: 90 },
    { name: "b", seconds: 10 },
  ];
  expect(unknownShare(spans, { a: 1, b: 1 })).toBe(0);
  expect(unknownShare(spans, { a: 1 })).toBe(10);
  expect(unknownShare([], {})).toBe(0);
});

it("the look starts nothing without a green run, and fails with what the forge said", async () => {
  const none = await command(
    "list",
    [{ match: ["run", "list"], stdout: "[]" }],
    REPOSITORY,
  );
  expect(none).toMatchObject({ code: 0, out: "" });
  expect(none.err).toContain("no green run to read");
  const broken = await command(
    "list",
    [{ match: ["run"], stderr: "HTTP 503\n", exitCode: 1 }],
    REPOSITORY,
  );
  expect(broken).toMatchObject({ code: 1, out: "" });
  expect(broken.err).toContain("HTTP 503");
});

it("the stage writes the times of the newest green run for all five suites in one commit, and then finds nothing to do", async () => {
  const repo = repository();
  const first = await command("write", GREEN, repo);
  expect(first, first.err).toMatchObject({
    code: 0,
    said: { result: "refreshed" },
  });
  for (const [weights, file] of Object.values(SUITES))
    expect(JSON.parse(readFileSync(join(repo, weights), "utf8"))).toEqual({
      [file]: 7,
    });
  expect(git(repo, "status", "--porcelain")).toBe("");
  expect(git(repo, "log", "-1", "--format=%s").trim()).toBe(
    "Refresh the recorded test times",
  );
  const again = await command("write", GREEN, repo);
  expect(again).toMatchObject({ code: 0, said: { result: "nothing" } });
});
