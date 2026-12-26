// Keeps the recorded times fresh that deal the test files to CI's runners (docs/quality.md, "The
// files are dealt by time"):
//
//   node checking/times.mjs list            the command of the automation `test-times`: lists one item
//                                           when the times are out of date, and says how much of each
//                                           suite has none on standard error
//   node factory/checking/times.mjs write   the command of the stage `test_times`: writes the times
//                                           from the reports of main's newest green run and commits them
//                                             { "result": "refreshed" }, or
//                                             { "result": "nothing", "reason": "..." }
//
// Exit code 75: the forge did not answer, run it again later. `list` changes nothing.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { fileSpans, mergeReports, parseReport } from "../../quality/time-budget.ts";
import { REPOSITORY } from "../poll/main.mjs";
import { asStage, git, Later, plain } from "../release/tested.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
/** What part of a suite's time may be in files without a recorded one, in percent. */
export const STALE = 5;
/** The recorded times of each suite, by the name its reports are kept under. */
const SUITES = {
  "gate-linux": "test/weights/linux.json",
  "gate-windows": "test/weights/windows.json",
  "app-linux": "test/weights/app-linux.json",
  "app-windows": "test/weights/app-windows.json",
  browser: "test/browser/weights.json",
};
const BUFFER = 256 * 1024 * 1024;

function gh(args) {
  try {
    return execFileSync("gh", args, { encoding: "utf8", maxBuffer: BUFFER, timeout: 300_000 });
  } catch (error) {
    throw new Later(`gh ${args[0]} ${args[1]}: ${plain(error.stderr || error.message)}`);
  }
}

/** Gives `use` each suite's report in main's newest green run and a folder; no report without such a run. */
function withReports(use) {
  const asked = ["-R", REPOSITORY, "-w", "ci.yml", "-b", "main", "-e", "push", "-s", "success", "-L", "1"];
  const [run] = JSON.parse(gh(["run", "list", ...asked, "--json", "databaseId"]));
  const dir = mkdtempSync(join(tmpdir(), "ofs-test-times-"));
  try {
    const reports = {};
    for (const suite of run === undefined ? [] : Object.keys(SUITES)) {
      const to = join(dir, suite);
      const which = ["--pattern", `vitest-report-${suite}-*`, "--dir", to];
      gh(["run", "download", String(run.databaseId), "-R", REPOSITORY, ...which]);
      // One of each runner.
      const kept = readdirSync(to, { recursive: true }).filter((name) => name.endsWith(".json"));
      reports[suite] = mergeReports(kept.map((name) => readFileSync(join(to, name), "utf8")));
    }
    return use(reports, dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** What each file of a report took, for the files `root` still holds. */
function timesOf(report, root) {
  const held = new Set(git(root, ["ls-files", "-z"]).split("\0"));
  return fileSpans(parseReport(report), root, held).filter(({ name }) => held.has(name));
}

const recorded = (root, suite) => JSON.parse(readFileSync(join(root, SUITES[suite]), "utf8"));

/** What part of the time in `spans` is in files that `known` has no time of, in percent. */
export function unknownShare(spans, known) {
  const sum = (some) => some.reduce((all, { seconds }) => all + seconds, 0);
  const all = sum(spans);
  return all === 0 ? 0 : (sum(spans.filter(({ name }) => known[name] === undefined)) / all) * 100;
}

function list(root) {
  withReports((reports) => {
    const shares = Object.entries(reports).map(([suite, report]) => ({
      suite,
      share: unknownShare(timesOf(report, root), recorded(root, suite)),
    }));
    const said = shares.map(({ suite, share }) => `${suite} ${share.toFixed(1)}%`).join(", ");
    const words = `Time in test files without a recorded time: ${said || "no green run to read"}.`;
    process.stderr.write(`${words}\n`);
    if (!shares.some(({ share }) => share >= STALE)) return;
    const item = {
      key: new Date().toISOString().slice(0, 10),
      ticket: "X-test-times",
      title: "Refresh the recorded test times",
      request: `${words} Write the times of main's newest green run, so that the runners of CI get equal shares again.`,
      criteria: [
        "Given the test files of a suite, when its runners are dealt their shares, then the times they are dealt by are those of main's newest green run.",
      ],
    };
    process.stdout.write(`${JSON.stringify(item)}\n`);
  });
}

function write(root) {
  return withReports((reports, dir) => {
    for (const [suite, report] of Object.entries(reports)) {
      const file = join(dir, `${suite}.json`);
      writeFileSync(file, report);
      execFileSync(process.execPath, ["quality/time.ts", "weights", file], { cwd: root, stdio: "ignore" });
    }
    const files = Object.values(SUITES);
    if (git(root, ["status", "--porcelain", "--", ...files]) === "")
      return { result: "nothing", reason: "the recorded times are those of main's newest green run" };
    git(root, ["commit", "--quiet", "-m", "Refresh the recorded test times", "--", ...files]);
    return { result: "refreshed" };
  });
}

const script = process.argv[1] && realpathSync(process.argv[1]);
if (script && import.meta.url === pathToFileURL(script).href) {
  const [what] = process.argv.slice(2);
  if (what === "write") await asStage(() => write(process.cwd()));
  else if (what === "list") {
    try {
      list(ROOT);
    } catch (error) {
      process.stderr.write(`test-times: ${plain(error.message)}\n`);
      process.exitCode = 1;
    }
  } else {
    process.stderr.write("usage: node times.mjs list | write\n");
    process.exitCode = 2;
  }
}
