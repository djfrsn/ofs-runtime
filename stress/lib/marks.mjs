/**
 * The witness of a scenario. The agents, checks and commands of its tasks write a line when they
 * begin and a line when they end, in a file of the scenario's own. So what ran, and how much of it
 * at once, is known without asking the runtime, and can be held against what its log says.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const marksFile = (dir) => join(dir, "marks.jsonl");

/**
 * What an agent that runs in `cwd` does, and for which task: `agent` does the task's work, in the
 * task's workspace. `title` writes the task's title beside that work, in `title/<task>` of the
 * factory's folder, and takes no run slot (docs/cli.md). Anything not in that folder counts as work.
 * The last id in the path is the task's: the scenario itself may run in the workspace of a task.
 */
export function agentAt(cwd) {
  return {
    what: /\/title\/t-[a-z0-9]{6,}$/.test(cwd) ? "title" : "agent",
    task: cwd.match(/\bt-[a-z0-9]{6,}\b/g)?.at(-1),
  };
}

/** One write of one short line to a file opened for appending: lines of two processes never mix. */
export function mark(file, fields) {
  const line = { at: Date.now(), pid: process.pid, ...fields };
  appendFileSync(file, `${JSON.stringify(line)}\n`);
}

export function readMarks(dir) {
  const file = marksFile(dir);
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));
}

/**
 * The process groups of what the runtime started. An agent leads a group of its own, and a
 * command runs in the group of its shell, which it names itself.
 */
export function groupsMarked(dir) {
  return new Set(readMarks(dir).map(({ group, pid }) => group ?? pid));
}

/**
 * The marks as spans: `{ what, task, stage, pid, from, to, units }`. `to` is undefined for one
 * that never wrote its end: it was killed, or it still runs.
 */
export function spansOf(marks) {
  const spans = [];
  const open = new Map();
  for (const { at, pid, edge, ...rest } of marks) {
    if (edge === "begin") {
      const span = { ...rest, pid, from: at, to: undefined };
      open.set(pid, span);
      spans.push(span);
    } else {
      const span = open.get(pid);
      if (span !== undefined) span.to = at;
      open.delete(pid);
    }
  }
  return spans;
}
