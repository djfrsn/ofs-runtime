/**
 * `x-ofs.heavyCommands`: the commands a factory calls heavy for its own agents. Each entry
 * becomes one deny rule of the factory's permission policy, and the reason tells the agent to run
 * the command through `ofs check-slot` instead, so an agent's own test run waits for a slot of
 * the same queue the runtime's checks wait for (docs/harness.md, docs/execution.md).
 *
 * Only what the factory names is queued: a narrow test file run directly is not heavy and is not
 * refused.
 */
import { z } from "zod";
import { DEFAULT_QUEUE, NO_QUEUE, QUEUE_NAME } from "../exec/queue-types.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import type { PermissionRule } from "./permissions.js";

/** One group of command patterns that belong to one queue. */
const entrySchema = z
  .object({
    commands: z.array(z.string().min(1)).min(1),
    queue: z
      .string()
      .refine((q) => q !== NO_QUEUE && QUEUE_NAME.test(q))
      .optional(),
    reason: z.string().min(1).optional(),
  })
  .strict();

const heavySchema = z.object({
  heavyCommands: z.array(entrySchema).optional(),
});

/** A call of `ofs check-slot`, up to the end of the command it stands in. */
const CHECK_SLOT = "\\bofs\\b[^;&|\\n]*\\bcheck-slot\\b";

/** `--queue <name>` or `--queue=<name>`, as `ofs check-slot` takes it. */
const QUEUE_OPTION = "--queue[=\\s]+";

/** What separates one command of a line from the next (`;`, `&&`, `||`, `|`, a new line). */
const BETWEEN_COMMANDS = "[;&|\\n]";

/**
 * A call of `ofs check-slot` that takes a slot of **this** queue: of the default queue, one that
 * names no other queue; of any other, one that names it. A call that names another queue is not
 * this command's slot, so it does not make the command allowed (decision D-queue-6).
 */
function throughSlot(queue: string): string {
  return queue === DEFAULT_QUEUE
    ? `${CHECK_SLOT}(?![^;&|\\n]*${QUEUE_OPTION}(?!${DEFAULT_QUEUE}\\b))`
    : `${CHECK_SLOT}[^;&|\\n]*${QUEUE_OPTION}${queue}\\b`;
}

/**
 * The factory's pattern, refused in a command of the line that does not itself go through
 * `ofs check-slot` for that queue. Every command of the line is read on its own, so
 * `ofs check-slot -- a; npm run check` refuses the second command and allows the first, and
 * `ofs check-slot -- npm run check` is allowed whatever stands before it.
 */
function bareOnly(pattern: string, queue: string): string {
  const slot = throughSlot(queue);
  // From the start of a command, through characters at which no such call begins, to the pattern.
  return `(?:^|${BETWEEN_COMMANDS})(?:(?!${slot})[^;&|\\n])*(?:${pattern})`;
}

/** What `ofs check-slot` call the agent is told to use. */
function through(queue: string): string {
  return queue === DEFAULT_QUEUE
    ? "ofs check-slot -- <command>"
    : `ofs check-slot --queue ${queue} -- <command>`;
}

/** The deny rules of a factory's heavy commands, and what was wrong with the declaration. */
export interface HeavyCommandRules {
  rules: PermissionRule[];
  diagnostics: Diagnostic[];
  /** Every queue the entries name, for `ofs doctor`. */
  queues: string[];
}

/** Reads `x-ofs.heavyCommands` of a factory and turns each entry into one deny rule. */
export function heavyCommandRules(
  factory: EffectiveFactory,
): HeavyCommandRules {
  const x = factory.ext["x-ofs"];
  // A factory with no `x-ofs` at all, or one whose `x-ofs` is not a mapping (its own error),
  // declares no heavy command.
  if (x === undefined || x === null)
    return { rules: [], queues: [], diagnostics: [] };
  const parsed = heavySchema.safeParse(x);
  if (!parsed.success) {
    return {
      rules: [],
      queues: [],
      diagnostics: [
        {
          code: "x-ofs/heavy-commands-invalid",
          severity: "error",
          message:
            "x-ofs.heavyCommands is a list of { commands: [<regular expression>…], queue?: <queue name>, reason?: <text> }",
        },
      ],
    };
  }
  const entries = parsed.data.heavyCommands ?? [];
  const diagnostics: Diagnostic[] = [];
  const rules: PermissionRule[] = [];
  const queues: string[] = [];
  for (const [index, entry] of entries.entries()) {
    const queue = entry.queue ?? DEFAULT_QUEUE;
    const bad = entry.commands.filter((pattern) => !compiles(pattern));
    for (const pattern of bad) {
      diagnostics.push({
        code: "x-ofs/heavy-commands-invalid-pattern",
        severity: "error",
        message: `x-ofs.heavyCommands entry ${index + 1} has an invalid regular expression: ${pattern}`,
      });
    }
    if (bad.length > 0) continue;
    queues.push(queue);
    rules.push({
      action: "deny",
      kinds: ["execute"],
      commands: entry.commands.map((pattern) => bareOnly(pattern, queue)),
      reason: `${entry.reason ?? "this command is heavy on this factory's machines"}: run it as \`${through(queue)}\`, which waits for a slot of the ${queue} queue`,
    });
  }
  return { rules, diagnostics, queues };
}

/** Whether the pattern is a regular expression this runtime can compile. */
function compiles(pattern: string): boolean {
  try {
    return new RegExp(pattern) instanceof RegExp;
  } catch {
    return false;
  }
}
