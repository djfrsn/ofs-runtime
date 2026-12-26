/**
 * Starts a task for the page: the body of `POST /api/act/start` becomes what `ofs run --detach`
 * would start, through the function that command calls (`startTask`), always detached. The task
 * is queued and nothing of it runs here: a runner takes it, and without one it waits for
 * `ofs start`. The event says where it came from: the starter's `via` is `control-room`.
 */
import type { StartBody, Started } from "../../act.js";
import { RegistryError } from "../../../registry/registry.js";
import { startTask, type StartOptions } from "../../../runtime/api.js";
import { NewTaskError } from "../../../runtime/new-task.js";
import { LookupError } from "../../../runtime/records.js";
import {
  FactoryNotRunnableError,
  openRuntime,
} from "../../../runtime/runtime.js";
import type { Starter } from "../access.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** `ofs run --detach` for this request; its criteria are a file, which is the person's to name. */
const runCommand = (body: StartBody) =>
  shell([
    "ofs",
    "run",
    "--detach",
    "--factory",
    body.factory,
    ...(body.ticket === undefined ? [] : ["--ticket", body.ticket]),
    ...(body.name === undefined ? [] : ["--name", body.name]),
    ...(body.branch === undefined ? [] : ["--branch", body.branch]),
    ...(body.landsIn === undefined ? [] : ["--lands-in", body.landsIn]),
    ...(body.causedBy === undefined ? [] : ["--caused-by", body.causedBy]),
    "--",
    body.request,
  ]);

const firstLine = (text: string) => text.split("\n", 1)[0] ?? "";

/** What the runtime is asked to start. */
const startOf = (
  { criteria, branch, ...body }: StartBody,
  starter: Starter,
): StartOptions => ({
  ...body,
  // Never run here, whatever was sent.
  detach: true,
  targetBranch: branch,
  actor: { ...starter, via: "control-room" },
  causedBy: body.causedBy === undefined ? undefined : { task: body.causedBy },
  // The field of the form, left empty.
  criteriaText: criteria?.trim() === "" ? undefined : criteria,
  documents: body.documents?.map((one) => ({ ...one, source: one.name })),
});

/** What the page says of a field that is wrong. */
function fieldText({ field, problem, message }: NewTaskError): string {
  if (field === "criteria") return `the criteria: text ${problem}`;
  return field === "documents" ? problem : message;
}

/** Queues the task of `body` as `starter`, on the machine whose environment is `env`. */
export async function startFor(
  env: NodeJS.ProcessEnv,
  starter: Starter | { reason: string },
  body: StartBody,
): Promise<Started> {
  const command = runCommand(body);
  if ("reason" in starter) throw new ActRefused(403, starter.reason, command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const { task, earlier } = await startTask(runtime, startOf(body, starter));
    return {
      task: { id: task.id, factory: task.factory.id },
      runnerAlive: runtime.machine.runtimeProcess()?.alive ?? false,
      ...(earlier !== undefined && { earlier: earlier.text }),
    };
  } catch (error) {
    if (error instanceof NewTaskError)
      throw new ActRefused(422, fieldText(error), command);
    // The first line alone: the lines after it list every factory with its folder.
    if (error instanceof RegistryError)
      throw new ActRefused(404, firstLine(error.message), command);
    if (
      error instanceof LookupError ||
      error instanceof FactoryNotRunnableError
    )
      throw new ActRefused(422, pathless(error.message, runtime.home), command);
    throw new ActRefused(
      500,
      "the task could not be started; the command says why in a terminal",
      command,
    );
  } finally {
    await runtime.close();
  }
}
