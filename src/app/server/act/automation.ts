/**
 * Asks for an automation to run now, for the page: the body of `POST /api/act/automation/run`
 * goes to the function `ofs triggers run` calls (`askToRun`), as whoever may start a task there.
 * Nothing runs here: the request waits in the factory's state for a runner.
 */
import type {
  AutomationAsked,
  AutomationRunBody,
} from "../../act-automation.js";
import { RegistryError } from "../../../registry/registry.js";
import { askToRun } from "../../../runtime/ask-automation.js";
import { LookupError } from "../../../runtime/records.js";
import {
  FactoryNotRunnableError,
  openRuntime,
} from "../../../runtime/runtime.js";
import type { Starter } from "../access.js";
import { ActRefused, pathless, shell } from "./refused.js";

/** Keeps the request of `body` as `starter`, on the machine whose environment is `env`. */
export async function runAutomationFor(
  env: NodeJS.ProcessEnv,
  starter: Starter | { reason: string },
  { factory, automation }: AutomationRunBody,
): Promise<AutomationAsked> {
  const command = shell([
    "ofs",
    "triggers",
    "run",
    automation,
    "--factory",
    factory,
  ]);
  if ("reason" in starter) throw new ActRefused(403, starter.reason, command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    const { does, ask, kept, runnerAlive } = await askToRun(runtime, {
      factory,
      automation,
      actor: { ...starter, via: "control-room" },
    });
    return { does, at: new Date(ask.at).toISOString(), kept, runnerAlive };
  } catch (error) {
    // The first line alone: the lines after it list every factory with its folder.
    if (error instanceof RegistryError)
      throw new ActRefused(404, error.message.split("\n", 1)[0] ?? "", command);
    if (
      error instanceof LookupError ||
      error instanceof FactoryNotRunnableError
    )
      throw new ActRefused(422, pathless(error.message, runtime.home), command);
    throw new ActRefused(
      500,
      "the automation could not be asked for; the command says why in a terminal",
      command,
    );
  } finally {
    await runtime.close();
  }
}
