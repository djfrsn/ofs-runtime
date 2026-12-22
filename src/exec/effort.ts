/**
 * The reasoning effort one task asked for (`ofs run --effort`, the `effort` field of the MCP
 * tool `start_task`): a level per role, recorded on `task.created` and used, for that task only,
 * in place of the `reasoningLevel` the machine config gives that role (docs/cli.md,
 * docs/harness.md). Nothing here reads a level from the risk tier or from the change: the
 * person who starts the task sets it (decisions 396 and 397).
 */
import type { EffectiveWorker } from "../model/types.js";
import { ROLE_NAME, workerRole } from "../review/roles.js";
import type { OfsEvent } from "./events.js";

/** A reasoning level per role name, as the task recorded it. */
export type TaskEffort = Record<string, string>;

/** The role the plain form (`--effort high`) names: the one that writes the code. */
const IMPLEMENTER = "implementer";
/**
 * The older name of that role, still read as the same role (D-names-1). An effort is recorded
 * under it, so that the events and the JSON answers keep the key they always had.
 */
const IMPLEMENTER_KEY = "worker";

/** The key a role's level is recorded under. */
function effortKey(role: string): string {
  return role === IMPLEMENTER ? IMPLEMENTER_KEY : role;
}

/** The name a person reads for a recorded key. */
function shownRole(key: string): string {
  return key === IMPLEMENTER_KEY ? IMPLEMENTER : key;
}

/**
 * What a level may look like. Which levels exist is the agent's own business (each adapter
 * offers its own, and `ofs models <adapter>` lists them), so only the shape is checked here.
 */
const EFFORT_LEVEL_RULE =
  "a plain word: a letter or digit, then letters, digits, `-` and `_`, at most 32 characters in all";
const LEVEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;

function pairProblem(role: string, level: string): string | undefined {
  if (!ROLE_NAME.test(role))
    return `${JSON.stringify(role)} is not a role name: a letter or digit, then letters, digits, \`-\` and \`_\``;
  if (!LEVEL_PATTERN.test(level))
    return `the level of role \`${shownRole(role)}\` is ${JSON.stringify(level)}, which is not ${EFFORT_LEVEL_RULE}`;
  return undefined;
}

/**
 * The level an effort names for a role, when it names one. Own entries only: `constructor` and
 * `toString` are role names like any other, and what a task did not ask for must not come out of
 * `Object.prototype`. The implementer's level is found under either of its two names.
 */
export function effortLevel(
  effort: TaskEffort,
  role: string | undefined,
): string | undefined {
  if (role === undefined) return undefined;
  const key = effortKey(role);
  const name = [key, shownRole(key)].find((n) => Object.hasOwn(effort, n));
  return name === undefined ? undefined : effort[name];
}

/** The first rule an effort breaks, or undefined when every role and level fits. */
export function effortProblem(effort: TaskEffort): string | undefined {
  for (const [role, level] of Object.entries(effort)) {
    const problem = pairProblem(role, level);
    if (problem !== undefined) return problem;
  }
  return undefined;
}

/**
 * The values of `--effort` (and of `start_task`'s `effort`) as one effort: `high` is the level of
 * the role `implementer` (`worker` is its older name), `reviewer=high` names another role, and the
 * same role twice is a mistake, not a silent last word.
 */
export function parseEffort(
  values: readonly string[],
): { effort: TaskEffort } | { problem: string } {
  const effort: TaskEffort = {};
  for (const value of values) {
    const at = value.indexOf("=");
    const role = effortKey(at < 0 ? IMPLEMENTER : value.slice(0, at));
    const level = at < 0 ? value : value.slice(at + 1);
    const problem = pairProblem(role, level);
    if (problem !== undefined) return { problem };
    // `Object.hasOwn`, never `effort[role] !== undefined`: a role may be called `constructor`,
    // and the inherited member of that name is not a level this task asked for.
    const earlier = effortLevel(effort, role);
    if (earlier !== undefined)
      return {
        problem: `role \`${shownRole(role)}\` is given twice (\`${earlier}\` and \`${level}\`)`,
      };
    effort[role] = level;
  }
  return { effort };
}

/** The effort the task asked for, from its `task.created`. Empty for a task that asked for none. */
export function taskEffort(events: readonly OfsEvent[]): TaskEffort {
  for (const event of events)
    if (event.type === "task.created") return event.payload.effort ?? {};
  return {};
}

/**
 * The worker as this task runs it: when the task named a level for the role the worker declares
 * (`x-role`), that level in place of the one its harness carries. A worker that declares no role
 * is returned unchanged — roles are what a level is asked for by, and a worker without one runs
 * on what the factory files give it on every machine (docs/review.md).
 */
export function withTaskEffort(
  worker: EffectiveWorker,
  effort: TaskEffort,
): EffectiveWorker {
  const level = effortLevel(effort, workerRole(worker));
  if (level === undefined) return worker;
  return { ...worker, harness: { ...worker.harness, reasoningLevel: level } };
}

/** `implementer=high, reviewer=low`: how `ofs show` and the task's log line say it. */
export function effortText(effort: TaskEffort): string {
  return Object.entries(effort)
    .map(([role, level]) => `${shownRole(role)}=${level}`)
    .join(", ");
}
