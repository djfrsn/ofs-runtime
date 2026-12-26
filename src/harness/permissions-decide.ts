/**
 * How a request is decided by a policy (`permissions.ts`): the rules it matches, a deny rule over
 * any allow rule, the policy's default when none matches. In a file of its own so that a command
 * that only checks the machine config loads no reader of command lines (`test/cli/startup.test.ts`).
 */
import path from "node:path";
import { TARGET_HINT } from "../model/commands.js";
import type {
  PermissionDecision,
  PermissionPolicy,
  PermissionQuery,
  PermissionRule,
} from "./permissions.js";
import {
  canonicalPath,
  commandPaths,
  locate,
  namesUnder,
  type PathLocation,
} from "./permissions-paths.js";
import { refusedTarget } from "./permissions-targets.js";
import { withoutText } from "./permissions-text.js";

function compile(patterns: string[] | undefined): RegExp[] | undefined {
  return patterns?.map((p) => new RegExp(p));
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
  if (rule.under && !namesUnder(query, rule.under, rule.except)) return false;
  return pathsMatch(rule, query);
}

/** Commands that write where an argument says, without a redirect. */
const WRITES_ARGUMENT =
  /\b(?:tee|cp|ln|rsync|install|touch|mkdir|tar|unzip|curl|wget|patch)\b|\bsed\b.*\s-\w*i/;

/**
 * The request as the rules about commands read it: its command line without the text in it, and
 * without the paths only that text names. The request itself when there is none, and when a
 * command that writes where an argument says is given a path outside the workspace: what refuses
 * such a line today may be its text alone, and it stays refused.
 */
function withoutTextOf(
  query: PermissionQuery,
  homes: string[],
): PermissionQuery {
  if (query.command === undefined) return query;
  const command = withoutText(query.command);
  if (command === query.command) return query;
  const read = { ...query, command };
  if (query.kind === "execute") {
    const all = new Set(commandPaths(query.command));
    const stated = query.paths.filter((p) => !all.has(p));
    read.paths = [...stated, ...commandPaths(command)];
  }
  return WRITES_ARGUMENT.test(command) && locate(read, homes) === "outside"
    ? query
    : read;
}

const LONGEST_TARGET = 200;

/** The reason of a refusal for what a command changes: what it was, why, and what to do instead. */
function namingTarget(
  reason: string,
  { target, why }: { target: string; why: string },
): string {
  const line = target.replace(/\s+/g, " ");
  const named =
    line.length > LONGEST_TARGET ? `${line.slice(0, LONGEST_TARGET)}…` : line;
  return `${reason}${TARGET_HINT}${named} (${why}); write in the workspace, or in the scratch folder where the task has one, by a plain path`;
}

/** Decides one request. Deny rules win over allow rules; `default` applies when nothing matches. */
export function evaluatePermission(
  policy: PermissionPolicy,
  query: PermissionQuery,
): PermissionDecision {
  const homes = policy.rules.flatMap((rule) => rule.under ?? []);
  const location = locate(query, homes);
  const read = withoutTextOf(query, homes);
  const readLocation = read === query ? location : locate(read, homes);
  // Taking the text out only ever loosens: a deny rule must match the line with it and without it,
  // an allow rule either of them.
  const matches = (rule: PermissionRule): boolean => {
    const whole = ruleMatches(rule, query, location);
    if (read === query || rule.wholeLine === true) return whole;
    if (whole === (rule.action === "allow")) return whole;
    return ruleMatches(rule, read, readLocation);
  };
  let allow: PermissionDecision | undefined;
  for (const [index, rule] of policy.rules.entries()) {
    const matched = matches(rule);
    let reason = rule.reason ?? `rule ${index + 1}`;
    if (rule.targets === true) {
      if (rule.kinds?.includes(query.kind) === false) continue;
      const refused = refusedTarget(query, homes, matched);
      if (refused === undefined) continue;
      reason = namingTarget(reason, refused);
    } else if (!matched) continue;
    const decision: PermissionDecision = {
      action: rule.action,
      reason,
      rule: index,
    };
    if (rule.from !== undefined) decision.from = rule.from;
    if (rule.action === "deny") return decision;
    allow ??= decision;
  }
  if (allow !== undefined) return allow;
  const byDefault: PermissionDecision = {
    action: policy.default,
    reason: `no rule matched; default is ${policy.default}`,
  };
  if (policy.defaultFrom !== undefined) byDefault.from = policy.defaultFrom;
  return byDefault;
}
