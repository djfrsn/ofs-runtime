/**
 * Whether a delegate may answer a gate, and with which answers, and whether it may give a command for
 * a task: the checks of `delegate.ts` and `delegate-commands.ts`, apart from the write. A module of
 * its own so that one who only reads (the control room's server, which says for each open gate and
 * each task what its session may do) asks the same functions the act itself goes through, and there
 * is one list of rights. It reaches nothing that writes an answer or gives a command.
 */
import type { DelegateRulePayload } from "../exec/events.js";
import type { GateRecord, Store } from "../exec/store.js";
import { AGENT_SESSION_MARKER } from "../harness/env.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import {
  acceptRuleFor,
  commandRuleFor,
  coveringRule,
  placeText,
  type AcceptRule,
  type CommandRule,
  type DelegableCommand,
  type DelegateRule,
  type GatePlace,
} from "../registry/delegates.js";

/** The part of the runtime the checks read: its environment and the machine config. */
export interface DelegateMachine {
  readonly env: NodeJS.ProcessEnv;
  config(): MachineConfig;
}

/** A delegate's answer that is refused, with the one sentence that says why. Exit code 2. */
export class DelegateError extends Error {}

/**
 * The entry that lets `delegate` accept a change of this factory's files, or what is missing for
 * it, in words: the check of `ofs accept --as`, apart from the write.
 */
export function acceptEntryOf(
  runtime: Pick<DelegateMachine, "config">,
  factory: Pick<RegisteredFactory, "id" | "name">,
  delegate: string,
): AcceptRule | { missing: string } {
  const mapping = runtime.config().delegates?.[delegate];
  const rule = mapping && acceptRuleFor(mapping, factory);
  if (rule !== undefined) return rule;
  const name = JSON.stringify(delegate);
  return {
    missing:
      mapping === undefined
        ? `this machine declares no delegate ${name}`
        : `delegate ${name} has no \`accept\` entry for factory ${factory.name}`,
  };
}

/** Whether an environment variable is present and not empty. */
const isSet = (value: string | undefined): boolean =>
  value !== undefined && value !== "";

/**
 * Whether the gate declares `x-ofs.answeredBy: person`. Read from the `gate.opened` event of the
 * task's log, which carries the gate as it was declared when it opened: a gate answered today is
 * the gate the worker presented, whatever the factory's files say now.
 */
function personOnly(store: Store, gate: GateRecord): boolean {
  return store
    .eventsOf(gate.taskId, ["gate.opened"])
    .some(
      (event) =>
        event.payload.gateId === gate.id &&
        event.payload.answeredBy === "person",
    );
}

/**
 * The rule of `delegate` that covers this gate, or the sentence that refuses it. `action` is what
 * the delegate was asked to do, for the refusal (`answer a gate`, `note a gate`). What the rule's
 * `answers` allow is not looked at here: an answer is checked against them, a note is not
 * (decision 392).
 */
export function coveringRuleOf(
  runtime: Pick<DelegateMachine, "config">,
  place: GatePlace,
  delegate: string,
  action: string,
): DelegateRule {
  const mapping = runtime.config().delegates?.[delegate];
  if (mapping === undefined) {
    throw new DelegateError(
      `refusing to ${action} as ${delegate}: this machine declares no delegate ${JSON.stringify(delegate)} (declare it under \`delegates\` in config.yaml, see docs/config.md).`,
    );
  }
  const rule = coveringRule(mapping, place);
  if (rule === undefined) {
    throw new DelegateError(
      `refusing to ${action} as ${delegate}: no rule of this delegate covers ${placeText(place)}.`,
    );
  }
  return rule;
}

/** `rule` when it allows `choice` at this gate; the sentence that refuses it otherwise. */
export function allowedChoice(
  rule: DelegateRule,
  place: GatePlace,
  delegate: string,
  choice: string | undefined,
): DelegateRule {
  if (
    rule.answers !== undefined &&
    (choice === undefined || !rule.answers.includes(choice))
  ) {
    throw new DelegateError(
      `refusing to answer a gate as ${delegate}: its rule for ${placeText(place)} allows only ${rule.answers.join(", ")}${choice === undefined ? "" : ` (got ${JSON.stringify(choice)})`}.`,
    );
  }
  return rule;
}

/** The rule as it is written into the event: the fields the person declared, and no others. */
export function ruleRecord(rule: DelegateRule): DelegateRulePayload {
  const out: DelegateRulePayload = { factory: rule.factory, gate: rule.gate };
  if (rule.stage !== undefined) out.stage = rule.stage;
  if (rule.answers !== undefined) out.answers = [...rule.answers];
  return out;
}

/** Where the gate is, by the names a rule may use. */
export function placeOf(entry: RegisteredFactory, gate: GateRecord): GatePlace {
  return {
    factoryId: entry.id,
    factoryName: entry.name,
    stage: gate.stage,
    gate: gate.gate,
  };
}

/**
 * A worker of a task never answers a gate and never notes one, delegate or not: the runtime marks
 * every agent process it starts, and a command of such a process is refused whether the marker
 * reaches this command through the runtime's environment or through this process's own. `action`
 * is what was asked, and `why` the half-sentence that says what a worker never does.
 */
export function refuseInsideAgentSession(
  runtime: Pick<DelegateMachine, "env">,
  delegate: string,
  action = "answer a gate",
  why = "a worker of a task never answers a gate",
): void {
  if (
    !isSet(process.env[AGENT_SESSION_MARKER]) &&
    !isSet(runtime.env[AGENT_SESSION_MARKER])
  )
    return;
  throw new DelegateError(
    `refusing to ${action} as ${delegate}: this command runs inside an agent session (${AGENT_SESSION_MARKER} is set), and ${why}.`,
  );
}

/** What each command does, for a refusal. */
const ACTIONS = {
  retry: "retry a task",
  reopen: "reopen a task",
  cancel: "cancel a task",
  pause: "pause a task",
  stop: "stop a task",
  resume: "resume a task",
  resolve: "resolve a task",
  say: "write to a task",
  mark: "give a person's mark",
} satisfies Record<DelegableCommand, string>;

/**
 * The rule that gives `delegate` the command for a task of this factory (`ofs <command> <task>
 * --as <delegate>`), or the sentence that refuses it: inside an agent session of the runtime, for a
 * name this machine does not declare, and where no rule of that name gives the command there.
 */
export function delegateCommandRule(
  machine: DelegateMachine,
  factory: Pick<RegisteredFactory, "id" | "name">,
  command: DelegableCommand,
  delegate: string,
): CommandRule {
  refuseInsideAgentSession(
    machine,
    delegate,
    ACTIONS[command],
    "a worker of a task is nobody's delegate",
  );
  const mapping = machine.config().delegates?.[delegate];
  const rule = mapping && commandRuleFor(mapping, factory, command);
  if (rule !== undefined) return rule;
  const name = JSON.stringify(delegate);
  const missing =
    mapping === undefined
      ? `this machine declares no delegate ${name}`
      : `no rule of delegate ${name} gives it ${command} in factory ${factory.name}`;
  throw new DelegateError(
    `refusing to ${ACTIONS[command]} as ${delegate}: ${missing}. The rule that would allow it, which a person declares in config.yaml (docs/config.md): delegates.${delegate}.commands: [{ factory: ${factory.name}, commands: [${command}] }].`,
  );
}

/**
 * The rule of `delegate` that covers an open gate, or the sentence that refuses it: inside an agent
 * session of the runtime, at a gate only a person may answer, for a name this machine does not
 * declare, and where no rule of that name covers the gate. Whether the rule allows one answer is
 * `allowedChoice`.
 */
export function delegateRuleAt(
  machine: DelegateMachine,
  at: { entry: RegisteredFactory; gate: GateRecord; store: Store },
  delegate: string,
): DelegateRule {
  refuseInsideAgentSession(machine, delegate);
  const { entry, gate, store } = at;
  if (personOnly(store, gate)) {
    throw new DelegateError(
      `refusing to answer a gate as ${delegate}: gate ${gate.gate} of stage ${gate.stage} declares \`x-ofs.answeredBy: person\`, so only a person may answer it.`,
    );
  }
  return coveringRuleOf(
    machine,
    placeOf(entry, gate),
    delegate,
    "answer a gate",
  );
}
