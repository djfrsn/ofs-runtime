/**
 * Who acts in a command of this machine, as its events record it (`src/exec/actor.ts`). It says
 * what the command knows and checks nothing: who **may** act is `human.ts` and `delegate.ts`.
 */
import { userInfo } from "node:os";
import { actorNameProblem, type Actor } from "../exec/actor.js";
import { MachineConfigError } from "../registry/config.js";
import { agentActor, sessionMarker, startedForTask } from "./agent-marker.js";
import type { Runtime } from "./runtime.js";

/** Gives the person's name in place of the machine config's and the operating system's. */
const ACTOR_VARIABLE = "OFS_ACTOR";

/** The part of the runtime a name is read from, and where a warning about it goes. */
type Machine = Pick<Runtime, "env" | "config" | "configFile">;

/** The operating system's name of this process's user. */
function systemUserName(env: NodeJS.ProcessEnv): string {
  try {
    return userInfo().username;
  } catch {
    // A user id without an entry in the system's user table (a container).
    return env["USER"] || "unknown";
  }
}

/** `actor.name` of the machine config; a config that cannot be used names nobody. */
function configuredName(machine: Pick<Machine, "config">): string | undefined {
  try {
    return machine.config().actor?.name;
  } catch (error) {
    // `ofs stop` works with an invalid config, and needs a name like every other command.
    if (error instanceof MachineConfigError) return undefined;
    throw error;
  }
}

/** The runtimes that already said their `OFS_ACTOR` is ignored: one command asks for a name often. */
const warned = new WeakSet<Machine>();

/**
 * The name `OFS_ACTOR` gives. One that cannot be a name is ignored with one warning line: a name is
 * a record only, and must not keep a command (`ofs stop`) from its work.
 */
function givenName(machine: Machine): string | undefined {
  const given = machine.env[ACTOR_VARIABLE];
  if (given === undefined) return undefined;
  const problem = actorNameProblem(given);
  if (problem === undefined) return given.trim();
  if (!warned.has(machine)) {
    warned.add(machine);
    machine.configFile.onNotice(
      `warning: ${ACTOR_VARIABLE} is ignored: it ${problem}`,
    );
  }
  return undefined;
}

/** The person's name: `OFS_ACTOR`, else `actor.name` of the machine config, else the user's name. */
function personName(machine: Machine): string {
  return (
    givenName(machine) ?? configuredName(machine) ?? systemUserName(machine.env)
  );
}

/**
 * The same name for one who only reads (the control room's server): it warns nobody, so an
 * `OFS_ACTOR` that cannot be a name is passed over in silence.
 */
export function readerName(reader: Pick<Machine, "env" | "config">): string {
  return (
    givenActorName(reader.env) ??
    configuredName(reader) ??
    systemUserName(reader.env)
  );
}

/** The name `OFS_ACTOR` gives in `env`, when it can be a name; nothing is said of one that cannot. */
export function givenActorName(env: NodeJS.ProcessEnv): string | undefined {
  const given = env[ACTOR_VARIABLE];
  return given !== undefined && actorNameProblem(given) === undefined
    ? given.trim()
    : undefined;
}

/** The way in a caller of the human channel names (`HumanActor.channel`), when it is a known one. */
function viaOf(channel: string | undefined): Actor["via"] | undefined {
  if (channel === undefined || channel === "cli") return "cli";
  return channel === "ui" || channel === "control-room"
    ? "control-room"
    : undefined;
}

/**
 * A person who acts through the human channel. It agrees with the `by` and `channel` recorded
 * beside it: a caller that names the person (`by`) names the actor, and so does one that knows who
 * the person is (`name`, the control room's server). Undefined for a channel that is none of the
 * ways in the field knows. In a command the runtime runs for a task it is marked as the task's.
 */
export function personActor(
  machine: Machine,
  who: { by?: string; channel?: string; name?: string } = {},
): Actor | undefined {
  const via = viaOf(who.channel);
  if (via === undefined) return undefined;
  const { by = "human" } = who;
  const name = who.name ?? (by === "human" ? personName(machine) : by);
  const actor: Actor = { kind: "person", name, via };
  if (startedForTask(machine.env)) actor.ofTask = true;
  return actor;
}

/**
 * The person a delegate acts for: the one the machine config names, since that config declares the
 * delegate, else the operating system's user. Never `OFS_ACTOR`, which in a coding agent's shell
 * may name the delegate itself.
 */
export function delegatingPerson(
  machine: Pick<Machine, "env" | "config">,
): string {
  return configuredName(machine) ?? systemUserName(machine.env);
}

/** A delegate of a person, under the name the machine config declares. */
export function delegateActor(
  delegate: string,
  via: Actor["via"] = "cli",
): Actor {
  return { kind: "delegate", name: delegate, via };
}

/**
 * Who runs a command that is not a person's alone (`ofs run`, `resume`, `stop`, `score`): an agent
 * when its environment carries an agent's marker, else a person. The markers name no role. A command
 * of a task runs under the person's name, and is marked as the task's.
 */
export function commandActor(machine: Machine): Actor {
  if (sessionMarker(machine.env) !== undefined)
    return agentActor("cli", machine.env);
  const name = personName(machine);
  const actor: Actor = { kind: "person", name, via: "cli" };
  if (startedForTask(machine.env)) actor.ofTask = true;
  return actor;
}
