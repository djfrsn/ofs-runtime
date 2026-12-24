/**
 * What a task's check or command runs in a scenario, and what `ofs exec` runs in the work pool's:
 *
 *   node step.mjs <marks file> <what> <milliseconds>
 *
 * It marks its begin and its end, and waits in between. It keeps no processor busy: what is
 * tested is who may run, and a loaded machine would say nothing more about that.
 */
import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { mark } from "./marks.mjs";

const [file, what, milliseconds] = process.argv.slice(2);
const group = Number(
  spawnSync("ps", ["-o", "pgid=", "-p", String(process.pid)], {
    encoding: "utf8",
  }).stdout,
);
const about = {
  what,
  group,
  task: process.env.OFS_TASK_ID,
  stage: process.env.OFS_STAGE,
  units: Number(process.env.OFS_UNITS ?? 0),
};
mark(file, { ...about, edge: "begin" });
await sleep(Number(milliseconds));
mark(file, { ...about, edge: "end" });
