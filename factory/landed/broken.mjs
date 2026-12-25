// The command of the stage `broken`, where a task of the automation `after-landing` starts
// (docs/guarantees.md, "This repository's own factory"), and the condition of its gate.
//
//   node broken.mjs        writes { "mend": true, "guarantee": "<id>" }, from the key of the item
//                          that started the task (list.mjs). It fails for any other task.
//   node broken.mjs gone   exit code 0 when `guarantees.yaml` has no budget of that id (any more):
//                          the stage `mended` could then measure nothing, and a person is asked.
//
// It only reads the task and the file, so it can be run again after a stop.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { readGuarantees } from "../../guarantees/format.mjs";

const shown = spawnSync(`ofs show ${process.env.OFS_TASK_ID} --json`, {
  shell: true,
  encoding: "utf8",
  maxBuffer: 256 * 1024 * 1024,
});
if (shown.status !== 0) throw new Error(`the task could not be read: ${shown.stderr}`);
const { trigger } = JSON.parse(shown.stdout);
if (trigger?.automation !== "after-landing")
  throw new Error("this stage is for the tasks that the automation after-landing starts");
const [guarantee] = trigger.key.split("@");

/** Whether the file has the budget; one that cannot be read has none. */
function isThere() {
  try {
    return readGuarantees("guarantees.yaml").guarantees.some(
      ({ id, kind }) => id === guarantee && kind === "budget",
    );
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return false;
  }
}

if (process.argv[2] === "gone") process.exitCode = isThere() ? 1 : 0;
else writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify({ mend: true, guarantee }));
