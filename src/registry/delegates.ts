/**
 * Delegates: the named answerers a person declares in the machine config so that an agent of
 * theirs may answer a gate for them (`ofs answer <gate> <choice> --as <delegate>`, docs/cli.md),
 * accept a change of a factory's files (`ofs accept <task> --as <delegate>`), or give a person's
 * command for a task (`ofs retry | reopen | cancel | resolve | say <task> --as <delegate>`), or a mark only a
 * person may give (`ofs mark --as <delegate>`).
 *
 * This module holds the shape only — the schema of the config's `delegates` map and the
 * functions that say whether a rule covers a gate, a factory or a command. Whether a given answer
 * is allowed, and the refusal when it is not, is `src/runtime/delegate.ts` (for accepting and for
 * the commands, `delegate-accept.ts` and `delegate-commands.ts` beside it); nothing of the
 * agent-facing API reaches those modules.
 */
import { z } from "zod";

/** Delegate names: the keys of the machine config's `delegates` map. */
const DELEGATE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

const oneFactory = z
  .string()
  .min(1)
  .refine((f) => f !== "*", {
    message: "must name one factory by id or name, not *",
  });

/**
 * One gate a delegate may answer. `factory` names one factory by id or name; `*` is refused, so a
 * person who means several factories writes one rule per factory. `stage` narrows the rule to the
 * gate of one stage. Without `answers` the rule allows every answer the gate declares.
 */
const delegateRuleSchema = z
  .object({
    factory: oneFactory,
    gate: z.string().min(1),
    stage: z.string().min(1).optional(),
    answers: z.array(z.string().min(1)).min(1).optional(),
  })
  .strict();

/** One factory whose changed files a delegate may accept for a task. */
const acceptRuleSchema = z.object({ factory: oneFactory }).strict();

/** The commands of a person for a task that a delegate may be given, each by its own name. */
const DELEGABLE_COMMANDS = [
  "retry",
  "reopen",
  "cancel",
  "pause",
  "stop",
  "resume",
  "resolve",
  "say",
  "mark",
] as const;
export type DelegableCommand = (typeof DELEGABLE_COMMANDS)[number];

/** One factory, and the commands a delegate may give for its tasks. */
const commandRuleSchema = z
  .object({
    factory: oneFactory,
    commands: z
      .array(
        z.enum(DELEGABLE_COMMANDS, {
          error: `must be a command a delegate can be given: ${DELEGABLE_COMMANDS.join(", ")}`,
        }),
      )
      .min(1),
  })
  .strict();

/**
 * What a delegate may do. `accept` and `commands` are absent in a config written before they
 * existed: such a delegate accepts nothing and gives no command. Each list may be left out, but
 * not all three.
 */
const delegateSchema = z
  .object({
    gates: z.array(delegateRuleSchema).optional(),
    accept: z.array(acceptRuleSchema).optional(),
    commands: z.array(commandRuleSchema).optional(),
  })
  .strict()
  .refine((d) => (d.gates ?? d.accept ?? d.commands) !== undefined, {
    message: "needs at least one of gates, accept and commands",
  });

/** The machine config's `delegates`: a delegate's name to what it may do for the person. */
export const delegatesSchema = z.record(
  z
    .string()
    .regex(DELEGATE_NAME, "must be a delegate name (letters, digits, - and _)"),
  delegateSchema,
);

/** One rule as declared; it is written into `gate.answered` exactly as it stands here. */
export type DelegateRule = z.output<typeof delegateRuleSchema>;
export type DelegateMapping = z.output<typeof delegateSchema>;
/** One entry of `accept`; it is written into `factory.accepted` exactly as it stands here. */
export type AcceptRule = z.output<typeof acceptRuleSchema>;
/** One entry of `commands`; it is written into the command's event exactly as it stands here. */
export type CommandRule = z.output<typeof commandRuleSchema>;

/** The gate a delegate is asked to answer: where it is, by the names the rules use. */
export interface GatePlace {
  /** The factory's id. */
  factoryId: string;
  /** The factory's name. */
  factoryName: string;
  stage: string;
  gate: string;
}

/**
 * Whether `rule` covers `place`: the factory by id or name, the gate by name, and the stage when
 * the rule names one. A rule that names no stage covers the gate in every stage that declares it.
 */
function ruleCovers(rule: DelegateRule, place: GatePlace): boolean {
  if (rule.factory !== place.factoryId && rule.factory !== place.factoryName)
    return false;
  if (rule.gate !== place.gate) return false;
  return rule.stage === undefined || rule.stage === place.stage;
}

/** The rule that covers `place`, the first one declared; `undefined` when none does. */
export function coveringRule(
  mapping: DelegateMapping,
  place: GatePlace,
): DelegateRule | undefined {
  return mapping.gates?.find((rule) => ruleCovers(rule, place));
}

/** The entry of `accept` that covers the factory, by its id or name; `undefined` when none does. */
export function acceptRuleFor(
  mapping: DelegateMapping,
  factory: { id: string; name: string },
): AcceptRule | undefined {
  return mapping.accept?.find(
    (rule) => rule.factory === factory.id || rule.factory === factory.name,
  );
}

/** The entry of `commands` that gives `command` in the factory; `undefined` when none does. */
export function commandRuleFor(
  mapping: DelegateMapping,
  factory: { id: string; name: string },
  command: DelegableCommand,
): CommandRule | undefined {
  return mapping.commands?.find(
    (rule) =>
      (rule.factory === factory.id || rule.factory === factory.name) &&
      rule.commands.includes(command),
  );
}

/** The place in words, for a refusal: `gate ship of stage implement in web-factory`. */
export function placeText(place: GatePlace): string {
  return `gate ${place.gate} of stage ${place.stage} in ${place.factoryName}`;
}
