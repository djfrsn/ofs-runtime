/**
 * What the page is told about acting, as reads: who it acts as (`GET /api/session`), and what that
 * session may do at one gate (`GET /api/session/gate/<id>`) and with one task
 * (`GET /api/session/task/<id>`). All are answered from the request's identity (`access.ts`), the
 * machine config and the stores opened read-only; they write nothing and reach nothing that acts.
 * The rights of a delegate are asked of the functions the act itself goes through
 * (`src/runtime/delegate-rule.ts`), so there is one list of rights.
 */
import { randomBytes } from "node:crypto";
import {
  type Acts,
  type GateRights,
  type Right,
  rightsWith,
  type Session,
  type TaskAct,
  type TaskRights,
} from "../act.js";
import { CRITERIA_EVENTS, criteriaOnTable } from "../../exec/answerer.js";
import { criteriaRefusalAt } from "../../exec/rework-criteria.js";
import type { DelegableCommand } from "../../registry/delegates.js";
import {
  acceptEntryOf,
  delegateCommandRule,
  DelegateError,
  delegateRuleAt,
} from "../../runtime/delegate-rule.js";
import { LookupError } from "../../runtime/records.js";
import { HttpError } from "../../ui/server/http.js";
import type { Identity, Starter } from "./access.js";
import type { Machine } from "./started-by.js";
import type { FactoryStores } from "./stores.js";

/** Why a server started with `--read-only` does not act. */
export const READ_ONLY =
  "this control room was started with --read-only: it changes nothing. Run the command in a terminal on this machine";

const NO_SIGN_IN =
  "this control room is reached with an access token, which names no person: acting from it waits for sign-in. Run the command in a terminal on the machine it runs on";

/** A token for the acts of one server: made when it starts, kept in memory, never logged or written. */
export const newActToken = () => randomBytes(32).toString("base64url");

/** As what a request may act on this server. */
export function actsOf(identity: Identity, readOnly: boolean): Acts {
  if (readOnly) return { kind: "none", reason: READ_ONLY };
  return identity.acts ?? { kind: "none", reason: NO_SIGN_IN };
}

/** As whom a request may start a task on this server, or why it may not. */
export function starterOf(
  identity: Identity,
  readOnly: boolean,
): Starter | { reason: string } {
  if (readOnly) return { reason: READ_ONLY };
  return identity.starts ?? { reason: NO_SIGN_IN };
}

const startRight = (starter: Starter | { reason: string }): Right =>
  "reason" in starter ? { may: false, reason: starter.reason } : { may: true };

/** The answer of `GET /api/session`: the token goes only to a session that can do something. */
export function sessionOf(
  identity: Identity,
  readOnly: boolean,
  token: string | undefined,
): Session {
  const acts = actsOf(identity, readOnly);
  const starter = starterOf(identity, readOnly);
  const start = startRight(starter);
  return (acts.kind === "none" && !start.may) || token === undefined
    ? { acts, start }
    : { acts, start, token };
}

/** The answers of `allowed` the gate declares; every declared one when the rule names none. */
function choicesOf(
  declared: readonly string[] | undefined,
  allowed: readonly string[] | undefined,
): string[] | null {
  if (declared === undefined)
    return allowed === undefined ? null : [...allowed];
  return declared.filter((answer) => allowed?.includes(answer) ?? true);
}

type Act = TaskAct["act"];
type Factory = ReturnType<FactoryStores["task"]>["entry"];

/** The command each act is, by the name a rule of `delegates.<name>.commands` gives it. */
const COMMANDS = {
  cancel: "cancel",
  pause: "pause",
  stop: "stop",
  resume: "resume",
  retry: "retry",
  reopen: "reopen",
  resolve: "resolve",
  // The two answers to a near match are options of `ofs resolve`.
  confirm: "resolve",
  refuse: "resolve",
  say: "say",
} satisfies Record<Exclude<Act, "accept" | "rename">, DelegableCommand>;

/** Whether the delegate may do one act with a task of the factory, by the rule of its command. */
function delegateRight(
  machine: Machine,
  factory: Factory,
  act: Exclude<Act, "rename">,
  delegate: string,
): Right {
  if (act === "accept") {
    const rule = acceptEntryOf(machine, factory, delegate);
    return "missing" in rule
      ? {
          may: false,
          reason: `${rule.missing} (a person declares it under \`delegates\` in config.yaml, see docs/config.md)`,
        }
      : { may: true };
  }
  try {
    delegateCommandRule(machine, factory, COMMANDS[act], delegate);
    return { may: true };
  } catch (error) {
    if (error instanceof DelegateError)
      return { may: false, reason: error.message };
    throw error;
  }
}

/**
 * What a session that acts as `acts` may do with task `taskId`, and rename it as `starter`, who
 * may start one; 404 for a task that is not there.
 */
export function taskRights(
  stores: FactoryStores,
  machine: Machine,
  { acts, starter }: { acts: Acts; starter: Starter | { reason: string } },
  taskId: string,
): TaskRights {
  let entry: Factory;
  try {
    ({ entry } = stores.task(taskId));
  } catch (error) {
    if (error instanceof LookupError) throw new HttpError(404, error.message);
    throw error;
  }
  return rightsWith((act) => {
    if (act === "rename") return startRight(starter);
    if (acts.kind === "none") return { may: false, reason: acts.reason };
    if (acts.kind === "person") return { may: true };
    return delegateRight(machine, entry, act, acts.name);
  });
}

type At = ReturnType<FactoryStores["gate"]>;

/** The rights of a session that may answer with `choices`, and what of the criteria it may change. */
function answerable({ store, gate }: At, choices: string[] | null): GateRights {
  const takes = (choice?: string) =>
    criteriaRefusalAt(store, gate, choice) === undefined;
  const carrying = choices?.filter(takes) ?? (takes() ? null : []);
  if (carrying?.length === 0) return { may: true, choices };
  const list = criteriaOnTable(store.eventsOf(gate.taskId, CRITERIA_EVENTS));
  return { may: true, choices, criteria: { list, with: carrying } };
}

/** What a session that acts as `acts` may do at gate `gateId`; 404 for a gate that is not there. */
export function gateRights(
  stores: FactoryStores,
  machine: Machine,
  acts: Acts,
  gateId: string,
): GateRights {
  if (acts.kind === "none") return { may: false, reason: acts.reason };
  let at: ReturnType<FactoryStores["gate"]>;
  try {
    at = stores.gate(gateId);
  } catch (error) {
    if (error instanceof LookupError) throw new HttpError(404, error.message);
    throw error;
  }
  const { gate } = at;
  if (gate.status !== "open")
    return { may: false, reason: `gate ${gate.id} is already answered` };
  if (at.ended)
    return { may: false, reason: `the task of gate ${gate.id} has ended` };
  if (acts.kind === "person")
    return answerable(at, choicesOf(gate.answers, undefined));
  try {
    const rule = delegateRuleAt(machine, at, acts.name);
    const choices = choicesOf(gate.answers, rule.answers);
    return choices?.length === 0
      ? {
          may: false,
          reason: `the rule of ${acts.name} for this gate allows only ${rule.answers?.join(", ")}, and the gate takes none of them`,
        }
      : answerable(at, choices);
  } catch (error) {
    if (error instanceof DelegateError)
      return { may: false, reason: error.message };
    throw error;
  }
}
