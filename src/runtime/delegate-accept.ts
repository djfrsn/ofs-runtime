/**
 * Accepts a change of a factory's files for a task as a delegate: an agent that acts for a
 * person, under a name the person declared in the machine config with the factories whose changes
 * it may accept (`delegates.<name>.accept`, docs/config.md; `ofs accept <task> --as <delegate>`,
 * docs/cli.md).
 *
 * Like a delegate's answer to a gate (`delegate.ts`) this is not the human channel: it may come
 * from a coding agent's shell and from a terminal nobody sits at. What is checked is that the
 * command does not run inside an agent session the runtime itself started, and that the machine
 * declares this delegate for this factory. A refusal says what a person's refusal says, with what
 * is missing.
 *
 * Only the CLI imports this module: neither `api.ts` nor `src/mcp` reaches it (a test checks).
 */
import { DELEGATE_BY } from "../exec/answerer.js";
import type { Accepter } from "../exec/factory-accept.js";
import type { RegisteredFactory } from "../registry/config.js";
import { acceptRuleFor, type AcceptRule } from "../registry/delegates.js";
import { acceptForTask, type AcceptedChange } from "./accept-change.js";
import { delegateActor } from "./actor.js";
import { agentMarker } from "./agent-marker.js";
import { refuseInsideAgentSession, type DelegateActor } from "./delegate.js";
import { HumanOnlyError } from "./human.js";
import { locateTask } from "./records.js";
import type { Runtime } from "./runtime.js";

const ACTION = "accept a factory change";

/** The entry that lets `delegate` accept a change of this factory, or the refusal. */
function allowingEntry(
  runtime: Runtime,
  factory: RegisteredFactory,
  delegate: string,
): AcceptRule {
  const mapping = runtime.config().delegates?.[delegate];
  const rule = mapping && acceptRuleFor(mapping, factory);
  if (rule !== undefined) return rule;
  const name = JSON.stringify(delegate);
  const missing =
    mapping === undefined
      ? `this machine declares no delegate ${name}`
      : `delegate ${name} has no \`accept\` entry for factory ${factory.name}`;
  const marker = agentMarker(runtime.env);
  const where =
    marker === undefined
      ? ""
      : `this command runs inside a coding agent (${marker} is set), and `;
  throw new HumanOnlyError(
    ACTION,
    `${where}${missing} (a person declares it under \`delegates\` in config.yaml, see docs/config.md)`,
  );
}

/** Accepts the factory's files as they are now for one task, as the delegate `actor` names. */
export async function acceptFactoryChangeAsDelegate(
  runtime: Runtime,
  named: string,
  actor: DelegateActor,
): Promise<AcceptedChange> {
  const { delegate } = actor;
  refuseInsideAgentSession(
    runtime,
    delegate,
    ACTION,
    "a worker of a task never accepts a change of its factory",
  );
  const found = locateTask(runtime, named);
  const rule = allowingEntry(runtime, found.entry, delegate);
  const who: Accepter = {
    by: DELEGATE_BY,
    channel: actor.channel ?? "cli",
    delegate,
    rule: { factory: rule.factory },
    actor: delegateActor(delegate),
  };
  if (actor.interactive !== undefined) who.interactive = actor.interactive;
  return acceptForTask(runtime, found, who);
}
