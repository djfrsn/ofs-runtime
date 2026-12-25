/**
 * Records what was found in a task's merged change for the page: the body of
 * `POST /api/act/task/qa` holds the fields `ofs qa` takes, and goes through the function that
 * command calls (`recordQa`), so both leave the same record but for where it came from. It is
 * recorded as whoever the page acts as: the person, the delegate, or the agent whose session the
 * server was started in, which may record one as it may on the command line. A fix is queued and
 * never run here, as every task that is started from the page.
 */
import type { Acts } from "../../act.js";
import type { QaActed, QaBody } from "../../act-qa.js";
import { QaError } from "../../../exec/qa-ask.js";
import { DelegateError } from "../../../runtime/delegate.js";
import { recordQa } from "../../../runtime/qa.js";
import { LookupError } from "../../../runtime/records.js";
import {
  FactoryNotRunnableError,
  openRuntime,
} from "../../../runtime/runtime.js";
import type { Starter } from "../access.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** The same from a terminal; what no option says goes in a file, which is the person's to name. */
function commandOf({ task, fix, findings = [], ...check }: QaBody): string {
  const [{ what: found, file, line, ...finding } = { what: undefined }] =
    findings;
  const inFile = findings.length > 1 || (file ?? line) !== undefined;
  const words = ["ofs", "qa", task];
  if (check.result !== undefined) words.push(check.result);
  if (fix === true) words.push("--fix");
  if (inFile) return `${shell(words)} --from '<a file with the check>'`;
  const { result: _, ...ofCheck } = check;
  const options = { ...ofCheck, found, ...finding };
  // Joined, so that a value that begins with a dash is not read as an option.
  for (const [name, value] of Object.entries(options))
    if (value !== undefined) words.push(`--${name}=${value}`);
  return shell(words);
}

function refusalOf(error: unknown, command: string, home: string): ActRefused {
  const said = error instanceof Error ? pathless(error.message, home) : "";
  if (error instanceof DelegateError) return new ActRefused(403, said, command);
  if (error instanceof LookupError) return new ActRefused(404, said, command);
  if (error instanceof QaError || error instanceof FactoryNotRunnableError)
    return new ActRefused(422, said, command);
  return new ActRefused(
    500,
    "the check could not be recorded; the command says why in a terminal",
    command,
  );
}

/** Records the check of `body` as the delegate `acts` names, else as `starter`. */
export async function qaFor(
  env: NodeJS.ProcessEnv,
  { acts, starter }: { acts: Acts; starter: Starter | { reason: string } },
  body: QaBody,
): Promise<QaActed> {
  const command = commandOf(body);
  if ("reason" in starter) throw new ActRefused(403, starter.reason, command);
  const { task: named, fix = false, ...given } = body;
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const recorded = await recordQa(runtime, named, given, {
      interactive: false,
      via: "control-room",
      fix,
      ...(acts.kind === "delegate"
        ? { delegate: acts.name }
        : { actor: { ...starter, via: "control-room" } }),
    });
    const { task, check } = recorded;
    return {
      task: { id: task.id, factory: task.factory.id, status: task.status },
      runnerAlive: runtime.machine.runtimeProcess()?.alive ?? false,
      cycle: check.cycle,
      ...(recorded.fix !== undefined && { fix: recorded.fix.id }),
    };
  } catch (error) {
    throw refusalOf(error, command, runtime.home);
  } finally {
    await runtime.close();
  }
}
