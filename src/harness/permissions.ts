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
import type { Diagnostic } from "../model/types.js";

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
  ">",
];

/** The runtime's default policy. */
export function defaultPermissionPolicy(): PermissionPolicy {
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

function isInside(file: string, workspace: string): boolean {
  if (file === "/dev/null") return true;
  // A word with a shell expansion cannot be resolved here; treat it as outside.
  if (file.includes("$")) return false;
  const target = canonicalPath(
    path.isAbsolute(file) ? file : path.join(workspace, file),
  );
  const root = canonicalPath(workspace);
  return target === root || target.startsWith(root + path.sep);
}

/**
 * Path-like words of a command line: absolute paths, `~` paths, paths with `..` segments and
 * words with a shell expansion (`$HOME/x`, `"$TMPDIR"/..`), which count as outside the workspace.
 */
export function commandPaths(command: string): string[] {
  const words = command
    .split(/[\s;&|()<>`]+/)
    .map((w) => w.replace(/['"]/g, ""));
  const found: string[] = [];
  for (const word of words) {
    if (!word) continue;
    const value =
      word.includes("=") && !word.startsWith("/")
        ? word.slice(word.indexOf("=") + 1)
        : word;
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

function ruleMatches(
  rule: PermissionRule,
  query: PermissionQuery,
  location: PathLocation,
): boolean {
  if (rule.kinds && !rule.kinds.includes(query.kind)) return false;
  if (rule.location && rule.location !== location) return false;
  const tools = compile(rule.tools);
  const commands = compile(rule.commands);
  // `commands` and `tools` widen each other: a rule with both matches on either.
  if (commands || tools) {
    const name = query.toolName ?? query.title;
    const byCommand =
      commands !== undefined &&
      query.command !== undefined &&
      commands.some((r) => r.test(query.command ?? ""));
    const byTool = tools !== undefined && tools.some((r) => r.test(name));
    if (!byCommand && !byTool) return false;
  }
  const paths = compile(rule.paths);
  if (paths) {
    const relative = query.paths.map((p) =>
      path.isAbsolute(p)
        ? path.relative(canonicalPath(query.workspace), canonicalPath(p))
        : p,
    );
    if (!relative.some((p) => paths.some((r) => r.test(p)))) return false;
  }
  return true;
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
