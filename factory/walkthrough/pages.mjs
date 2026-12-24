// Says whether the task changed a page a person can see: the command of the stage `pages_changed`
// (docs/delivery.md, "The walkthrough of a page"). It reads one list of files and nothing else,
// because every task pays for it. It always exits with 0; the outputs file holds
//
//   { "pages": "changed" }   the task goes to `walkthrough`
//   { "pages": "none" }      it goes to `deliver`; with a `reason` when the list could not be read
//
// Environment: OFS_TASK_BASE and OFS_OUTPUTS_FILE, which the runtime sets.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

/** What is under `app/src` and on no page: the tests, and what sets them up. */
const TEST = /\.test\.tsx?$|\/test-setup\.ts$/;

/** The files of the control room's pages that differ between `base` and HEAD. */
function pageFiles(base) {
  if (!base) throw new Error("the task's log holds no base commit to compare with");
  const run = spawnSync("git", ["diff", "--name-only", "-z", base, "HEAD", "--", "app/src"], {
    encoding: "utf8",
    timeout: 60_000,
  });
  if (run.status !== 0)
    throw new Error(`git could not list the changed files: ${(run.stderr ?? "").trim()}`);
  return run.stdout.split("\0").filter((file) => file !== "" && !TEST.test(file));
}

/** What the stage ends with. */
function look(base) {
  try {
    return { pages: pageFiles(base).length === 0 ? "none" : "changed" };
  } catch (error) {
    // A recording is never worth stopping a task for.
    return { pages: "none", reason: error.message };
  }
}

const outcome = look(process.env.OFS_TASK_BASE);
writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
process.stdout.write(`walkthrough: pages: ${outcome.reason ?? outcome.pages}\n`);
