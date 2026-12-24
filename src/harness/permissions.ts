/**
 * The runtime's permission policy. Every ACP `session/request_permission` from every agent
 * is answered from one policy, without asking a person, so a run never waits for a human.
 *
 * A policy is plain data (it can come from `x-ofs.permissions` or the machine config):
 * rules over the tool kind, where the paths it touches are (inside the task workspace or
 * not), the tool name and, for `execute`, the command line. A matching `deny` rule wins over
 * any matching `allow` rule; when no rule matches, `default` applies.
 */
import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { z } from "zod";
import { ofsHome } from "../exec/home.js";
import type { Diagnostic } from "../model/types.js";
import { commandWords, runtimeStateRules } from "./permissions-state.js";

type PermissionAction = "allow" | "deny";

/** Where a request's paths are relative to the task workspace. */
type PathLocation = "inside" | "outside";

export interface PermissionRule {
  action: PermissionAction;
  /** ACP tool kinds (`read`, `edit`, `delete`, `move`, `search`, `execute`, `think`, `fetch`, `switch_mode`, `other`). Omitted: any kind. */
  kinds?: string[] | undefined;
  /**
   * `inside`: every path the request names is inside the workspace (a request that names
   * no path counts as inside). `outside`: at least one path is outside. Omitted: anywhere.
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
   * the workspace (links resolved on both sides). A word with a shell expansion never matches.
   * Used by the default policy for `$OFS_HOME`; not accepted in an override.
   */
  under?: string[] | undefined;
  /** Shown in transcripts and returned with the decision. */
  reason?: string | undefined;
}

export interface PermissionPolicy {
  /** Applies when no rule matches. */
  default: PermissionAction;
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
}

export interface PermissionDecision {
  action: PermissionAction;
  /** Why: the matching rule's reason, or a description of the default. */
  reason: string;
  /** Index of the deciding rule, absent when the default applied. */
  rule?: number;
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
        commands: [
          "\\bofs\\b[^;&|\\n]*\\banswer\\b",
          "\\bcli/main\\.js\\b[^;&|\\n]*\\banswer\\b",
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
        reason: "destructive command outside the workspace",
      },
      ...runtimeStateRules(ofsHome(env), path.join(homedir(), ".ofs")),
    ],
  };
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

function compile(patterns: string[] | undefined): RegExp[] | undefined {
  return patterns?.map((p) => new RegExp(p));
}

/** Resolves symlinks of the longest existing prefix, so `/tmp/x` and `/private/tmp/x` compare equal. */
export function canonicalPath(p: string): string {
  let current = path.resolve(p);
  const rest: string[] = [];
  while (!existsSync(current)) {
    const parent = path.dirname(current);
    if (parent === current) break;
    rest.unshift(path.basename(current));
    current = parent;
  }
  let real = current;
  try {
    real = realpathSync(current);
  } catch {
    // keep the resolved path
  }
  return path.join(real, ...rest);
}

/** Whether the canonical path `target` is `root` or inside it. */
function within(target: string, root: string): boolean {
  return target === root || target.startsWith(root + path.sep);
}

/** `file` resolved against the workspace, links resolved. */
function resolveIn(file: string, workspace: string): string {
  return canonicalPath(
    path.isAbsolute(file) ? file : path.join(workspace, file),
  );
}

function isInside(file: string, workspace: string): boolean {
  if (file === "/dev/null") return true;
  // A path with a `$` cannot be resolved here; treat it as outside. The words of a command whose
  // expansion can never name a path do not come here: `commandPaths` leaves them out.
  if (file.includes("$")) return false;
  return within(resolveIn(file, workspace), canonicalPath(workspace));
}

/**
 * Every place in `command` where one of `roots` is written, up to the end of that word: a path
 * glued to an option or a prefix (`-d @/x`, `file:/x`) that `commandPaths` does not split out.
 */
function embeddedPaths(command: string, roots: string[]): string[] {
  const found: string[] = [];
  for (const root of roots) {
    for (let at = command.indexOf(root); at !== -1; ) {
      const word = /^[^\s;&|()<>`'"]+/.exec(command.slice(at))?.[0] ?? root;
      found.push(word);
      at = command.indexOf(root, at + root.length);
    }
  }
  return found;
}

/**
 * Whether a path of the query is inside one of `folders` and not inside the workspace. For a
 * command only absolute paths count, and every spelling of a folder written anywhere in the
 * command: the shell's current folder is not known here, so a relative `..` is not resolved.
 */
function namesUnder(query: PermissionQuery, folders: string[]): boolean {
  const roots = folders.map((f) => canonicalPath(f));
  const workspace = canonicalPath(query.workspace);
  const named =
    query.kind === "execute"
      ? query.paths.filter((p) => path.isAbsolute(p))
      : query.paths;
  const written =
    query.command === undefined
      ? []
      : embeddedPaths(query.command, [
          ...new Set([...folders.map((f) => path.resolve(f)), ...roots]),
        ]);
  return [...named, ...written].some((file) => {
    if (file.includes("$")) return false;
    const target = resolveIn(file, query.workspace);
    return (
      !within(target, workspace) && roots.some((root) => within(target, root))
    );
  });
}

/**
 * Path-like words of a command line: absolute paths, `~` paths, paths with `..` segments and
 * words with a shell expansion (`$HOME/x`, `"$TMPDIR"/..`), which count as outside the workspace.
 * Left out are words that hold only safe expansions, exactly `$?`, `$!`, `$$`, `$#`, `$-` and
 * arithmetic on numbers and these, beside plain text (`SAFE_WORD` in `permissions-state.ts`: no
 * `/`, no other expansion). `$VAR`, `$(command)`, `$@`, `$*`, `$1` and `$?/../x` all count.
 */
export function commandPaths(command: string): string[] {
  const found: string[] = [];
  for (const value of commandWords(command)) {
    if (value.includes("$")) found.push(value);
    else if (value === "~" || value.startsWith("~/"))
      found.push(path.join(homedir(), value.slice(1)));
    else if (value.startsWith("/")) found.push(value);
    else if (
      value === ".." ||
      value.startsWith("../") ||
      value.includes("/../")
    )
      found.push(value);
  }
  return found;
}

function locate(query: PermissionQuery): PathLocation {
  return query.paths.every((p) => isInside(p, query.workspace))
    ? "inside"
    : "outside";
}

/** `commands` and `tools` widen each other: a rule with both matches on either. A rule with neither matches. */
function commandOrToolMatches(
  rule: PermissionRule,
  query: PermissionQuery,
): boolean {
  const tools = compile(rule.tools);
  const commands = compile(rule.commands);
  if (!commands && !tools) return true;
  const name = query.toolName ?? query.title;
  const byCommand =
    commands !== undefined &&
    query.command !== undefined &&
    commands.some((r) => r.test(query.command ?? ""));
  return byCommand || (tools !== undefined && tools.some((r) => r.test(name)));
}

/** A rule with `paths` matches when one of the request's paths matches one of them. */
function pathsMatch(rule: PermissionRule, query: PermissionQuery): boolean {
  const paths = compile(rule.paths);
  if (!paths) return true;
  const relative = query.paths.map((p) =>
    path.isAbsolute(p)
      ? path.relative(canonicalPath(query.workspace), canonicalPath(p))
      : p,
  );
  return relative.some((p) => paths.some((r) => r.test(p)));
}

function ruleMatches(
  rule: PermissionRule,
  query: PermissionQuery,
  location: PathLocation,
): boolean {
  if (rule.kinds && !rule.kinds.includes(query.kind)) return false;
  if (rule.location && rule.location !== location) return false;
  if (!commandOrToolMatches(rule, query)) return false;
  if (rule.under && !namesUnder(query, rule.under)) return false;
  return pathsMatch(rule, query);
}

/** Decides one request. Deny rules win over allow rules; `default` applies when nothing matches. */
export function evaluatePermission(
  policy: PermissionPolicy,
  query: PermissionQuery,
): PermissionDecision {
  const location = locate(query);
  let allow: PermissionDecision | undefined;
  for (const [index, rule] of policy.rules.entries()) {
    if (!ruleMatches(rule, query, location)) continue;
    const reason = rule.reason ?? `rule ${index + 1}`;
    if (rule.action === "deny") return { action: "deny", reason, rule: index };
    allow ??= { action: "allow", reason, rule: index };
  }
  return (
    allow ?? {
      action: policy.default,
      reason: `no rule matched; default is ${policy.default}`,
    }
  );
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
 * reported as diagnostics and leave the base policy unchanged.
 */
export function applyPolicyOverride(
  base: PermissionPolicy,
  override: unknown,
  source = "permissions",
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
  const policy: PermissionPolicy = {
    default: parsed.data.default ?? base.default,
    rules:
      parsed.data.mode === "replace" ? [...rules] : [...base.rules, ...rules],
  };
  return { policy, diagnostics };
}
