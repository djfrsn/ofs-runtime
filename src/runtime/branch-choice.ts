/**
 * The branch of a task started with `--branch auto` (docs/delivery.md, "A branch chosen by a
 * model"): one short turn of the small model reads the request and the names of the branches, and
 * the runtime makes a new branch when that is the answer. It runs under the task's lease, before
 * the workspace is prepared. Whatever goes wrong, the task goes on from the factory's branch and
 * its record says why.
 */
import { join } from "node:path";
import { TARGET_LOG_TYPES, taskTarget } from "../deliver/state.js";
import type { NewEvent } from "../exec/events.js";
import { newEvent } from "../exec/events.js";
import type { BranchChoice, NewBranch } from "../exec/events/task.js";
import type { BranchAsk } from "../exec/executor.js";
import { rootRunId, shortId } from "../exec/ids.js";
import { wantsTitle } from "../exec/title-log.js";
import { describeError } from "../harness/errors.js";
import {
  branchNameProblem,
  defaultBranch,
  inTheWayOf,
  makeBranch,
  NEW_BRANCH_MAX,
} from "../registry/new-branch.js";
import { findCheckout } from "../registry/registry.js";
import { branchesOf, branchTip } from "../registry/remote-branch.js";
import { repoLabel } from "../registry/remote.js";
import {
  type BranchAnswer,
  branchPrompt,
  branchSystemPrompt,
  readBranch,
} from "./branch-prompt.js";
import type { FactoryRuntime } from "./factory-runtime.js";
import type { Runtime } from "./runtime.js";
import {
  inEmptyFolder,
  mayBeOfTheModel,
  smallAgent,
  smallTurn,
  type SmallWork,
} from "./small-model.js";
import { titleTask } from "./title.js";
import { readTitle } from "./title-prompt.js";

/** Why the task goes on from the factory's branch, in words its record can hold. */
class NoChoice extends Error {}

/** A repository of the task, and the branches it has. */
interface Place {
  repository: string;
  checkout: string;
  names: readonly string[];
}

/** One task whose branch is chosen. */
interface Choosing extends BranchAsk {
  runtime: Runtime;
  prepared: FactoryRuntime;
}

/** The checkouts of the factory's repositories, by the names their events carry. */
function checkoutsOf({ runtime, prepared }: Choosing): Map<string, string> {
  const config = runtime.config();
  const found = new Map<string, string>();
  for (const repo of prepared.effective.repositories) {
    if (repo.deferred) continue;
    const checkout = findCheckout(config, repo);
    if (checkout === undefined)
      throw new NoChoice(`${repoLabel(repo)} has no checkout on this machine`);
    found.set(repoLabel(repo), checkout);
  }
  return found;
}

const placesOf = (choosing: Choosing): Promise<Place[]> =>
  Promise.all(
    [...checkoutsOf(choosing)].map(async ([repository, checkout]) => ({
      repository,
      checkout,
      names: (await branchesOf(checkout)).names,
    })),
  );

/** The factory's branch by name: the declared one, else the default branch of every repository. */
async function usualBranch(
  { prepared: { store }, taskId }: Choosing,
  places: readonly Place[],
): Promise<string | undefined> {
  const declared = taskTarget(store.eventsOf(taskId, TARGET_LOG_TYPES));
  if (declared !== undefined) return declared;
  const names = new Set(
    await Promise.all(places.map(({ checkout }) => defaultBranch(checkout))),
  );
  return names.size === 1 ? [...names][0] : undefined;
}

/** Asks one model, and a second one only when the account does not have the first. */
async function answerOf(
  work: SmallWork,
  asked: { request: string; names: string[]; usual: string | undefined },
  titled: boolean,
): Promise<BranchAnswer> {
  const { taskId, agent, signal } = work;
  const turn = (attempt: number, model: string) => ({
    kind: "branch" as const,
    system: branchSystemPrompt(titled),
    attempt,
    model,
    sessionKey: `${taskId}:branch:${shortId("n")}`,
    prompt: branchPrompt({ ...asked, titled, mark: shortId("request", 12) }),
  });
  const [cheapest, fallback] = agent.models;
  const { reply, model } = await smallTurn(work, turn(1, cheapest)).catch(
    (error: unknown) => {
      if (signal.aborted || fallback === undefined || !mayBeOfTheModel(error))
        throw error;
      return smallTurn(work, turn(2, fallback));
    },
  );
  if (!reply.ok) throw new NoChoice(reply.error);
  // Kept also when the branch cannot be used. Without one the title is asked for as for any task.
  const title = titled ? readTitle(reply.value) : undefined;
  if (title?.ok === true) titleTask(work, title.value, model);
  const answer = readBranch(reply.value);
  if (!answer.ok) throw new NoChoice(answer.error);
  return answer.value;
}

/** Has the model asked, in an empty folder and with a driver of its own. */
async function ask(
  { runtime, prepared, taskId, signal }: Choosing,
  names: string[],
  usual: string | undefined,
): Promise<BranchAnswer> {
  const { store, createDriver } = prepared;
  const agent = smallAgent(runtime, prepared, taskId);
  const request = store.getTask(taskId)?.request;
  if (!createDriver || agent === undefined || request === undefined)
    throw new NoChoice("the factory has no agent to ask");
  const titled = runtime.asksSmallModel && wantsTitle(store, taskId);
  const cwd = join(store.paths.dir, "branch", taskId);
  let answer: BranchAnswer | undefined;
  await inEmptyFolder(prepared, createDriver, cwd, async (driver) => {
    const work = { store, taskId, agent, driver, cwd, signal };
    answer = await answerOf(work, { request, names, usual }, titled);
  });
  if (answer === undefined) throw new NoChoice("there was no answer");
  return answer;
}

/** The new branch of an answer, with the newest commit of what it is cut from. Makes nothing. */
async function planned(
  { locks }: Choosing,
  answer: BranchAnswer,
  places: readonly Place[],
  usual: string | undefined,
): Promise<NewBranch> {
  const { branch = "", from = usual, why } = answer;
  const [first] = places;
  if (first === undefined) throw new NoChoice("there is no repository");
  const wrong = await branchNameProblem(first.checkout, branch);
  if (wrong !== undefined)
    throw new NoChoice(
      `the model named a new branch ${JSON.stringify(branch.slice(0, NEW_BRANCH_MAX))}: ${wrong}`,
    );
  if (from === undefined)
    throw new NoChoice("the model did not say what the new branch is cut from");
  const commits: NewBranch["commits"] = [];
  for (const { repository, checkout, names } of places) {
    const there = inTheWayOf(branch, names);
    if (there !== undefined)
      throw new NoChoice(
        `the model named ${branch} as a new branch, and ${repository} has ${there} already`,
      );
    if (!names.includes(from))
      throw new NoChoice(
        `the new branch was to be cut from ${JSON.stringify(from)}, which ${repository} does not have`,
      );
    commits.push({
      repository,
      commit: await branchTip(checkout, from, locks),
    });
  }
  return { branch, from, commits, why };
}

/** Pushes the new branch to every repository: once, and nothing where it is at that commit already. */
async function made(
  choosing: Choosing,
  plan: NewBranch,
): Promise<BranchChoice> {
  const checkouts = checkoutsOf(choosing);
  const done: string[] = [];
  for (const { repository, commit } of plan.commits) {
    const checkout = checkouts.get(repository);
    const problem =
      checkout === undefined
        ? "it has no checkout on this machine"
        : await makeBranch(checkout, plan.branch, commit);
    if (problem !== undefined)
      throw new NoChoice(
        `the branch ${plan.branch} could not be made in ${repository}: ${problem}${done.length === 0 ? "" : `; it was made in ${done.join(", ")} and is left there`}`,
      );
    done.push(repository);
  }
  return { use: "new", ...plan };
}

/** Asks the model and turns its answer into the branch; a new one is planned and recorded first. */
async function chosen(
  choosing: Choosing,
  record: (event: NewEvent) => void,
): Promise<BranchChoice> {
  const { prepared, taskId, signal } = choosing;
  // A run that was cut off had the answer already: the model is not asked again.
  const [begun] = prepared.store.eventsOf(taskId, ["branch.making"]);
  if (begun !== undefined) return made(choosing, begun.payload);
  const places = await placesOf(choosing);
  const usual = await usualBranch(choosing, places);
  // A task has one branch in all of its repositories.
  const shared = (places[0]?.names ?? []).filter((name) =>
    places.every(({ names }) => names.includes(name)),
  );
  const answer = await ask(choosing, shared, usual);
  const { use, branch, why } = answer;
  if (use === "default" || (use === "existing" && branch === usual))
    return { use: "default", why };
  if (use === "existing") {
    if (branch !== undefined && shared.includes(branch))
      return { use, branch, why };
    throw new NoChoice(
      `the model chose the branch ${JSON.stringify(branch ?? "")}, which is not there`,
    );
  }
  const plan = await planned(choosing, answer, places, usual);
  signal.throwIfAborted();
  record(newEvent("branch.making", plan));
  return made(choosing, plan);
}

/** Chooses the task's branch and records it. An abort decides nothing: the next run goes on. */
export async function chooseBranch(
  runtime: Runtime,
  prepared: FactoryRuntime,
  asked: BranchAsk,
): Promise<void> {
  const { store, entry } = prepared;
  const { taskId, signal } = asked;
  const record = (event: NewEvent) =>
    store.append(taskId, [event], { runId: rootRunId(taskId) });
  let choice: BranchChoice;
  try {
    choice = await chosen({ ...asked, runtime, prepared }, record);
  } catch (error) {
    choice = { use: "default", problem: describeError(error) };
  }
  if (signal.aborted) return;
  record(newEvent("branch.chosen", choice));
  // Asked for by itself only when the answer held none, or the model was not asked.
  runtime.writeTitle(entry, taskId, prepared);
}
