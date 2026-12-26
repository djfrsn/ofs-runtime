/**
 * The runtime's permission policy. Every ACP `session/request_permission` from every agent
 * is answered from one policy, without asking a person, so a run never waits for a human.
 *
 * A policy is plain data (it can come from `x-ofs.permissions` or the machine config):
 * rules over the tool kind, where the paths it touches are (inside the task workspace or
 * not), the tool name and, for `execute`, the command line. A matching `deny` rule wins over
 * any matching `allow` rule; when no rule matches, `default` applies.
 */
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { ofsHome } from "../exec/home.js";
import type { PolicyOwner } from "../model/permission-record.js";
import type { Diagnostic } from "../model/types.js";
import type { PathLocation } from "./permissions-paths.js";
import { runtimeStateRules } from "./permissions-state.js";

type PermissionAction = "allow" | "deny";

export interface PermissionRule {
  action: PermissionAction;
  /** ACP tool kinds (`read`, `edit`, `delete`, `move`, `search`, `execute`, `think`, `fetch`, `switch_mode`, `other`). Omitted: any kind. */
  kinds?: string[] | undefined;
  /**
   * `inside`: every path the request names is inside the workspace, the task's scratch folder or
   * the machine's temporary folder, or is a file of another task that a file tool reads (a request
   * that names no path counts as inside). `outside`: at least one path is outside. Omitted: anywhere.
   */
  location?: PathLocation | undefined;
  /** Regular expressions (JavaScript syntax) searched in the command line. Rules with `commands` match only requests that carry a command. */
  commands?: string[] | undefined;
  /** Regular expressions searched in the tool name (or the title when the agent reports no name). */
  tools?: string[] | undefined;
  /** Regular expressions searched in the request's paths (relative to the workspace when inside it). Matches when any path matches. */
  paths?: string[] | undefined;
  /**
   * Absolute folders. Matches when a path the request names is inside one of them and not inside
   * the workspace or the task's scratch folder (links resolved on both sides), nor a file of another
   * task that a file tool reads or a command names. A word with a shell expansion never matches.
   * Used by the default policy for `$OFS_HOME`; not accepted in an override.
   */
  under?: string[] | undefined;
  /** Folders inside those of `under` that the rule leaves alone; not accepted in an override either. */
  except?: string[] | undefined;
  /**
   * The rule reads the whole command line, the text in it too (`permissions-text.ts`). Used by the
   * default policy for the runtime's home and the variables that name it, which a script in any
   * language opens by naming them; not accepted in an override.
   */
  wholeLine?: boolean | undefined;
  /**
   * A deny rule on commands that holds for what a command of the line itself changes, and names it in
   * the refusal (`permissions-targets.ts`); `location` and `commands` decide a line in doubt. Used by
   * the default policy for destructive commands; not accepted in an override.
   */
  targets?: boolean | undefined;
  /** Shown in transcripts and returned with the decision. */
  reason?: string | undefined;
  /** Whose override it is of; absent for a rule of the runtime. */
  from?: OverrideOf;
}

/** Who may override the policy: the machine's config, or the factory. */
type OverrideOf = Exclude<PolicyOwner, "runtime">;

export interface PermissionPolicy {
  /** Applies when no rule matches. */
  default: PermissionAction;
  /** Whose override set the default; absent for the runtime's. */
  defaultFrom?: OverrideOf;
  rules: PermissionRule[];
}

/** What the policy looks at, extracted from an ACP permission request. */
export interface PermissionQuery {
  kind: string;
  title: string;
  toolName?: string;
  command?: string;
  /** Paths the request names (file locations; for `execute`, path-like words of the command). */
  paths: string[];
  /** The task workspace (the session's `cwd`). */
  workspace: string;
  /** The task's scratch folder; it counts as inside the workspace (`permissions-scratch.ts`). */
  scratch?: string;
  /** The machine's temporary folders, for a turn that has a scratch folder; they count as inside too. */
  temporary?: string[];
  /** The folders that hold the files of the factory's tasks, for such a turn: it may read them. */
  tasks?: string[];
}

export interface PermissionDecision {
  action: PermissionAction;
  /** Why: the matching rule's reason, or a description of the default. */
  reason: string;
  /** Index of the deciding rule, absent when the default applied. */
  rule?: number;
  /** What decided when it was no rule of the policy (`permissions-turn.ts`). */
  by?: "turn" | "saved-output";
  /** Whose the deciding rule or default is; absent for the runtime's. */
  from?: OverrideOf;
}

/**
 * The rule that decided, as `permission.decided` records it: `policy:<n>`, the n-th rule of the
 * policy in force counted from 1 (the default policy's rules come first unless an override replaced
 * them), or what decided in its place. Undefined when the policy's default applied.
 */
export function decidingRule(decision: PermissionDecision): string | undefined {
  if (decision.by !== undefined) return decision.by;
  return decision.rule === undefined
    ? undefined
    : `policy:${decision.rule + 1}`;
}

const DESTRUCTIVE_COMMANDS = [
  "\\brm\\b",
  "\\brmdir\\b",
  "\\bunlink\\b",
  "\\bmv\\b",
  "\\bdd\\b",
  "\\bshred\\b",
  "\\btruncate\\b",
  "\\bmkfs",
  "\\bchmod\\b",
  "\\bchown\\b",
  "\\bfind\\b.*\\s-delete\\b",
  "\\bgit\\b.*\\bclean\\b",
  // A redirect writes a file, except one that throws output away (`2>/dev/null`) or joins two
  // streams (`2>&1`): those write nothing, and agents put them on read-only commands all the time.
  ">(?!>?\\s*(?:/dev/null(?![\\w/.-])|&\\d))",
];

/**
 * The subcommand `answer` as a word of its own: not the end of a file's name
 * (`near-match-answer.test.ts`), its start (`answer.ts`) or a folder (`docs/answer/`).
 */
const ANSWER_WORD = "(?<![\\w./-])answer(?![\\w./-])";

/**
 * The subcommands of `gh pr` that change a pull request. The runtime opens and updates the pull
 * request of a task (docs/delivery.md), so none of them is an agent's; reading one (`list`,
 * `view`, `diff`, `checks`, `status`) stays allowed, because a reviewer and an implementer have
 * reason to look. `merge` has a deny rule of its own, with its own reason.
 */
const PR_WRITES = [
  "create",
  "edit",
  "close",
  "reopen",
  "ready",
  "review",
  "comment",
  "lock",
  "unlock",
];

/** The same for `glab mr`, whose verbs differ. */
const MR_WRITES = [
  "create",
  "update",
  "close",
  "reopen",
  "approve",
  "unapprove",
  "note",
];

/** Methods of `gh api` that are not a read: the other way to open or change a pull request. */
const WRITE_METHODS = [
  "POST",
  "PATCH",
  "PUT",
  "DELETE",
  "post",
  "patch",
  "put",
  "delete",
];

/**
 * The runtime's default policy. `env` decides `$OFS_HOME`, whose folders the policy keeps agents
 * out of (decision 241); default `process.env`.
 */
export function defaultPermissionPolicy(
  env: NodeJS.ProcessEnv = process.env,
): PermissionPolicy {
  return {
    default: "deny",
    rules: [
      {
        action: "allow",
        kinds: ["read", "search"],
        location: "inside",
        reason: "read inside the workspace",
      },
      {
        action: "allow",
        kinds: ["edit", "delete", "move"],
        location: "inside",
        reason: "change inside the workspace",
      },
      {
        action: "allow",
        kinds: ["execute"],
        reason: "commands are allowed unless denied",
      },
      {
        action: "allow",
        kinds: ["fetch", "think"],
        reason: "web reads and sub-tasks are allowed",
      },
      {
        action: "allow",
        kinds: ["other"],
        tools: ["^mcp__"],
        reason: "tools of the MCP servers the worker declares",
      },
      {
        action: "deny",
        commands: ["\\bgit\\b[^;&|\\n]*\\bpush\\b"],
        reason: "pushing is the runtime’s job, not the agent’s",
      },
      {
        action: "deny",
        commands: [
          "\\bgh\\b[^;&|\\n]*\\bpr\\s+merge\\b",
          "\\bglab\\b[^;&|\\n]*\\bmr\\s+merge\\b",
        ],
        reason: "merging is the runtime’s job, not the agent’s",
      },
      {
        action: "deny",
        commands: [
          `\\bgh\\b[^;&|\\n]*\\bpr\\s+(?:${PR_WRITES.join("|")})\\b`,
          `\\bglab\\b[^;&|\\n]*\\bmr\\s+(?:${MR_WRITES.join("|")})\\b`,
          // The same writes one level down: `gh api` with a method that is not a read.
          `\\bgh\\b[^;&|\\n]*\\bapi\\b[^;&|\\n]*(?:-X|--method)[=\\s]+(?:${WRITE_METHODS.join("|")})\\b`,
          // `gh api` sends a POST as soon as it is given a field or a body, with no method named
          // (a GraphQL mutation included). A read with a field (`-X GET -f q=…`) is refused too.
          "\\bgh\\b[^;&|\\n]*\\bapi\\b[^;&|\\n]*\\s(?:-[fF]|--field|--raw-field|--input)",
          // `gh stack` (github/gh-stack) pushes branches and opens pull requests by itself
          // (`link` with a branch name, `submit`, `push`, `sync`), so no subcommand is an agent's.
          "\\bgh\\b[^;&|\\n]*\\bstack\\s+\\w",
        ],
        reason:
          "a pull request is the runtime’s to open and to change, not the agent’s",
      },
      {
        action: "deny",
        // `answer` as a word of its own anywhere after the program, and not as part of a file's
        // name or path: `ofs exec -- npx vitest run test/runtime/near-match-answer.test.ts` runs
        // tests and answers nothing (58 such refusals in the dogfood log before 2026-12-24).
        commands: [
          `\\bofs\\b[^;&|\\n]*${ANSWER_WORD}`,
          `\\bcli/main\\.js\\b[^;&|\\n]*${ANSWER_WORD}`,
        ],
        tools: ["ofs[\\w-]*answer"],
        reason: "an agent must not answer its own gate",
      },
      {
        action: "deny",
        commands: ["\\bsudo\\b", "\\bsu\\s"],
        reason: "no privilege escalation",
      },
      {
        action: "deny",
        kinds: ["execute"],
        location: "outside",
        commands: DESTRUCTIVE_COMMANDS,
        targets: true,
        reason: "destructive command outside the workspace",
      },
      ...runtimeStateRules(ofsHome(env), path.join(homedir(), ".ofs")),
    ],
  };
}

// ---------------------------------------------------------------------------
// Overrides from factory or machine config
// ---------------------------------------------------------------------------

const ruleSchema = z
  .object({
    action: z.enum(["allow", "deny"]),
    kinds: z.array(z.string()).optional(),
    location: z.enum(["inside", "outside"]).optional(),
    commands: z.array(z.string()).optional(),
    tools: z.array(z.string()).optional(),
    paths: z.array(z.string()).optional(),
    reason: z.string().optional(),
  })
  .strict();

const overrideSchema = z
  .object({
    default: z.enum(["allow", "deny"]).optional(),
    /** `extend` (default) appends the rules to the base policy; `replace` drops the base rules. */
    mode: z.enum(["extend", "replace"]).optional(),
    rules: z.array(ruleSchema).optional(),
  })
  .strict();

/** The policy after an override, and what was wrong with the override. */
interface PolicyOverrideResult {
  policy: PermissionPolicy;
  diagnostics: Diagnostic[];
}

/**
 * Applies a policy override (the shape of `x-ofs.permissions` and of the machine config's
 * `permissions`) to a base policy. Invalid overrides and invalid regular expressions are
 * reported as diagnostics and leave the base policy unchanged. `from` marks what is the override's.
 */
export function applyPolicyOverride(
  base: PermissionPolicy,
  override: unknown,
  source = "permissions",
  from?: OverrideOf,
): PolicyOverrideResult {
  if (override === undefined || override === null)
    return { policy: base, diagnostics: [] };
  const parsed = overrideSchema.safeParse(override);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    return {
      policy: base,
      diagnostics: [
        {
          code: "permissions/invalid",
          severity: "error",
          message: `${source} is invalid: ${issues}`,
        },
      ],
    };
  }
  const diagnostics: Diagnostic[] = [];
  const rules = parsed.data.rules ?? [];
  for (const [index, rule] of rules.entries()) {
    for (const pattern of [
      ...(rule.commands ?? []),
      ...(rule.tools ?? []),
      ...(rule.paths ?? []),
    ]) {
      try {
        new RegExp(pattern);
      } catch {
        diagnostics.push({
          code: "permissions/invalid-pattern",
          severity: "error",
          message: `${source} rule ${index + 1} has an invalid regular expression: ${pattern}`,
        });
      }
    }
  }
  if (diagnostics.length > 0) return { policy: base, diagnostics };
  return { policy: overridden(base, parsed.data, rules, from), diagnostics };
}

function overridden(
  base: PermissionPolicy,
  given: { mode?: string | undefined; default?: PermissionAction | undefined },
  rules: PermissionRule[],
  from: OverrideOf | undefined,
): PermissionPolicy {
  const own = from === undefined ? rules : rules.map((r) => ({ ...r, from }));
  const policy: PermissionPolicy = {
    ...base,
    rules: given.mode === "replace" ? own : [...base.rules, ...own],
  };
  if (given.default === undefined) return policy;
  policy.default = given.default;
  if (from !== undefined) policy.defaultFrom = from;
  return policy;
}
