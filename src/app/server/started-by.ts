/**
 * The access of a control room on a person's own machine: every request is from whoever started
 * the server, and the page acts with exactly the rights the command line would give that process.
 *
 * - Started outside a coding agent's session (no agent marker in its environment, the check
 *   `assertHuman` makes): the person, under the name their events carry.
 * - Started inside one: the delegate `OFS_ACTOR` names, and nobody without it. Whether this
 *   machine declares that delegate, and for which gates, is asked gate by gate (`session.ts`).
 * - Started inside an agent session of the runtime itself: nobody. A worker of a task never
 *   answers a gate.
 *
 * Like the checks of the command line, this stops a well-behaved agent and accidents. It is no
 * boundary against a process of the same user, which can start the server under any environment.
 */
import type { Acts } from "../act.js";
import { AGENT_SESSION_MARKER } from "../../harness/env.js";
import { givenActorName, readerName } from "../../runtime/actor.js";
import { sessionMarker, startedForTask } from "../../runtime/agent-marker.js";
import type { MachineConfig } from "../../registry/config.js";
import type { Access, Identity, Starter } from "./access.js";

/** What the server reads of the machine it was started on. */
export interface Machine {
  readonly env: NodeJS.ProcessEnv;
  config(): MachineConfig;
}

const PERSON_ONLY =
  "Only a person answers gates from it: start the control room in your own terminal, or run the command there";

/** An agent that may give none of a person's commands, with the reason. It may start a task. */
const none = (reason: string, starts: Starter): Identity => ({
  name: "agent",
  acts: { kind: "none", reason } satisfies Acts,
  starts,
});

/** Who started the server, and as what the page may act. */
export function whoStarted(machine: Machine): Identity {
  const marker = sessionMarker(machine.env);
  // As `ofs run` records who starts a task (`commandActor`).
  const starterOf = (kind: Starter["kind"], name: string): Starter =>
    startedForTask(machine.env) ? { kind, name, ofTask: true } : { kind, name };
  if (marker === undefined) {
    const name = readerName(machine);
    return {
      name,
      acts: { kind: "person", name },
      starts: starterOf("person", name),
    };
  }
  const agent = starterOf("agent", "agent");
  if (marker === AGENT_SESSION_MARKER)
    return none(
      `this control room was started inside an agent session (${marker} is set), and a worker of a task never answers a gate. ${PERSON_ONLY}.`,
      agent,
    );
  const delegate = givenActorName(machine.env);
  if (delegate === undefined)
    return none(
      `this control room was started inside a coding agent (${marker} is set), and OFS_ACTOR names no delegate it could act as. ${PERSON_ONLY}.`,
      agent,
    );
  return {
    name: delegate,
    acts: { kind: "delegate", name: delegate },
    starts: agent,
  };
}

/** The access of a server that was given none: whoever started it, asked again at each request. */
export function startedBy(machine: Machine): Access {
  return { identify: () => whoStarted(machine) };
}
