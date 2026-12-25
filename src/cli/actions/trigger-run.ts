/**
 * The work of `ofs triggers run`; `src/cli/commands/start.ts` declares the command. It runs nothing
 * itself: it keeps the request for the runner (`runtime/ask-automation.ts`).
 */
import { actorText } from "../../exec/actor.js";
import { commandActor } from "../../runtime/actor.js";
import { type AskedToRun, askToRun } from "../../runtime/ask-automation.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

export interface TriggerRunFlags {
  factory?: string;
  json?: boolean;
}

/** `asked for 2026-03-04T03:00:00.000Z by sam (person) via cli`. */
function askedText({ ask }: AskedToRun): string {
  const by = ask.actor === undefined ? "" : ` by ${actorText(ask.actor)}`;
  return `asked for ${new Date(ask.at).toISOString()}${by}`;
}

function answerText(asked: AskedToRun): string {
  const name = `${asked.factory.name}/${asked.automation}`;
  const what = asked.does === "poll" ? "one poll" : "one task";
  const lines = [
    asked.kept
      ? `${name}: ${what} ${askedText(asked)}`
      : `${name}: already ${askedText(asked)}, and no runner has taken it yet; it runs once`,
    asked.runnerAlive
      ? `the runner takes it at its next look; see: ofs triggers ${asked.automation} --factory ${asked.factory.name}`
      : "no runner is running: nothing starts until one is on; start one with: ofs start",
  ];
  return `${lines.join("\n")}\n`;
}

export function triggerRunAction(
  context: CliContext,
  automation: string,
  { factory, json: asJson }: TriggerRunFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const asked = await askToRun(runtime, {
      automation,
      factory,
      actor: commandActor(runtime),
    });
    if (asJson === true)
      json(context.io, {
        ...asked,
        ask: { at: new Date(asked.ask.at).toISOString(), by: asked.ask.actor },
      });
    else context.io.stdout(answerText(asked));
    return EXIT.ok;
  });
}
