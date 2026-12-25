/**
 * The last look at what a delivery publishes, before the push, for a task a loop started
 * (docs/improve.md, "Loops that start tasks"): its request holds text of other tasks' logs, and none of it goes to
 * the remote. Read are the texts the agent supplies for the description, the message of each
 * commit the pull request would hold, and each line those commits add. A line the repository held
 * already at the task's base is no text the log gave away. Every other task is not looked at.
 */
import type { NewEvent, OfsEvent } from "../exec/events.js";
import { heldIn, type LogText, logTextOf } from "../exec/log-evidence.js";
import { ownChangeBase } from "../exec/task-base.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { DeliverOutputs } from "./compose.js";
import type { DeliverProblem, RunTool } from "./target.js";

interface Input {
  events: readonly OfsEvent[];
  pending: readonly NewEvent[];
  outputs: DeliverOutputs;
  dir: string;
  commit: string;
  git: string;
  run: RunTool;
}

const problem = (reason: string): DeliverProblem => ({
  cause: "log-text",
  reason,
});

/** What the agent is asked again with. */
const heldProblem = (where: string, line: string, how: string) =>
  problem(
    `${where} holds text of another task's log, which stays on this machine and never goes into a pull request (docs/improve.md): ${JSON.stringify(line.slice(0, 200))}. Say it in your own words${how}. Nothing was pushed`,
  );

/** The target of the last sync, that of this very step included. */
function lastSync({ events, pending }: Input): string | undefined {
  let target: string | undefined;
  for (const event of [...events, ...pending])
    if (event.type === "deliver.synced")
      target = event.payload.target ?? target;
  return target;
}

/** The first text of the description that holds text of the log. */
function inOutputs(
  log: LogText,
  { title, summary, approach, keyFunctions }: DeliverOutputs,
): DeliverProblem | undefined {
  const texts: Array<[string, string]> = [
    ["the title", title],
    ["the summary", summary],
    ["the approach", approach],
    ...keyFunctions.map(({ name, why }): [string, string] => [
      `the reason of the key function ${name}`,
      why,
    ]),
  ];
  for (const [where, text] of texts) {
    const line = heldIn(log, text);
    if (line !== undefined) return heldProblem(where, line, "");
  }
  return undefined;
}

/** The first line the commits add that is text of the log and was not in the repository before. */
async function inPatch(
  log: LogText,
  { git, dir, run }: Input,
  base: string,
  patch: string,
): Promise<string | undefined> {
  // Each hunk on its own: a text wrapped over lines is found, one put together from two files is not.
  for (const hunk of patch.split(/^(?:@@|diff ).*$/m)) {
    const fresh: string[] = [];
    for (const raw of hunk.split("\n")) {
      if (!raw.startsWith("+") || raw.startsWith("+++ ")) continue;
      const line = raw.slice(1);
      const known =
        heldIn(log, line) !== undefined &&
        (
          await run(
            git,
            ["-C", dir, "grep", "-qF", "-e", line.trim(), base],
            dir,
          )
        ).code === 0;
      if (!known) fresh.push(line);
    }
    const found = heldIn(log, fresh.join("\n"));
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Why the delivery would publish text of another task's log, or undefined when it would not. */
export async function logTextProblem(
  input: Input,
): Promise<DeliverProblem | undefined> {
  const { events, commit, git, dir, run } = input;
  const log = logTextOf(events);
  if (log === undefined) return undefined;
  const said = inOutputs(log, input.outputs);
  if (said !== undefined) return said;
  const recorded = workspaceRecord(events)?.repos?.[0]?.baseCommit;
  if (recorded === undefined) return undefined;
  const base = await ownChangeBase(dir, recorded, lastSync(input), commit);
  const range = `${base}..${commit}`;
  const read = (...args: string[]) =>
    run(git, ["-C", dir, "log", "--no-color", ...args, range], dir);
  const messages = await read("--format=%B");
  const patch = await read(
    "--format=",
    "--patch",
    "--no-ext-diff",
    "--no-renames",
  );
  if (messages.code !== 0 || patch.code !== 0)
    return problem(
      `the commits of the task could not be read, so whether they hold text of another task's log is not known: ${(messages.stderr || patch.stderr).trim().slice(0, 300)}. Nothing was pushed`,
    );
  const how =
    " in every commit of the branch that is not published yet: a later commit that takes it out leaves it in the history";
  const message = heldIn(log, messages.stdout);
  if (message !== undefined)
    return heldProblem("a commit message", message, how);
  const line = await inPatch(log, input, base, patch.stdout);
  return line === undefined ? undefined : heldProblem("the change", line, how);
}
