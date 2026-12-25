/** Reads what became of the tasks of a scenario, and holds each to what was asked of it. */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { git, WRITTEN } from "./home.mjs";
import { agentAt } from "./marks.mjs";
import { commandProblems, turnProblems } from "./judge.mjs";

const ENDED = ["completed", "failed", "cancelled", "resolved"];

/** The tasks of the factories as `ofs tasks --json` gives them. */
export async function listTasks(ofs, factories) {
  const lists = [];
  for (const { name } of factories)
    lists.push(
      ...JSON.parse(await ofs.must("tasks", "--factory", name, "--json")),
    );
  return lists;
}

export const hasEnded = ({ status }) => ENDED.includes(status);

/** The events of a task, as they are stored. */
export async function eventsOf(ofs, task) {
  const out = await ofs.must("log", task, "--json");
  return out
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => JSON.parse(line));
}

/**
 * The prompts the agents of each task were given, as the agents kept them: `agent` those for its
 * work, `title` those for its title.
 */
export function promptsByTask(dir) {
  const folder = join(dir, "agent-state");
  const prompts = new Map();
  for (const file of readdirSync(folder)) {
    let session;
    try {
      session = JSON.parse(readFileSync(join(folder, file), "utf8"));
    } catch {
      continue; // An agent was killed while it wrote its session.
    }
    const { what, task } = agentAt(session.cwd);
    const given = prompts.get(task) ?? { agent: [], title: [] };
    given[what].push(...session.prompts);
    prompts.set(task, given);
  }
  return prompts;
}

/** Whether the files of both turns are where the task's work is kept. */
function workProblems({ home, checkout }, { id, factory }) {
  const wanted = Object.values(WRITTEN);
  let found;
  if (checkout !== undefined && factory.name.startsWith("git")) {
    found = git(checkout, "ls-tree", "-r", "--name-only", `ofs/${id}`).split(
      "\n",
    );
  } else {
    const folder = join(home, "factories", factory.id, "workspaces", id);
    found = existsSync(folder) ? readdirSync(folder) : [];
  }
  const missing = wanted.filter((file) => !found.includes(file));
  return missing.length === 0
    ? []
    : [`${id} (${factory.name}): its work is lost: no ${missing.join(", ")}`];
}

/** Every promise about one task: it completed, once, and its work is there. */
export function taskProblems(where, task, events, spans) {
  const { id, status, factory } = task;
  if (status !== "completed") {
    const reason = events.findLast(({ type }) => type === "task.failed");
    const why = reason === undefined ? "" : `: ${reason.payload.reason}`;
    return [`${id} (${factory.name}) is ${status}, not completed${why}`];
  }
  return [
    ...turnProblems(id, events),
    ...commandProblems(id, events, spans),
    ...workProblems(where, task),
  ];
}

/** The tasks whose rows and events do not agree, by `ofs verify`. */
export async function verifyProblems(ofs, factories) {
  const problems = [];
  for (const { name } of factories) {
    const { out } = await ofs.run(
      "verify",
      "--all",
      "--json",
      "--factory",
      name,
    );
    for (const { taskId, consistent, differences } of JSON.parse(out).tasks)
      if (!consistent)
        problems.push(
          `${taskId} (${name}): ofs verify: ${differences.map((d) => d.message).join("; ")}`,
        );
  }
  return problems;
}
