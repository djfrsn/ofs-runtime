/**
 * The permission policy the stage's agent answers tool requests under. It is the factory's policy:
 * `x-ofs` has no per-stage override, so the same one applies to every stage, and the panel says
 * so. The rules are open: the policy is what the agent may do, so it is not hidden behind a click.
 */
import { useState } from "react";
import type {
  MapPermissionRuleView,
  MapPermissionsView,
} from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";
import { Badge } from "../../kit/badge.tsx";
import { cx } from "../../kit/cx.ts";
import { StagePart } from "./parts.tsx";

/** Where a rule comes from, in words. */
const RULE_SOURCE = {
  runtime: "the runtime",
  machine: "this machine",
  factory: "the factory",
} satisfies { readonly [F in MapPermissionRuleView["from"]]: string };

/** One condition of a rule: the patterns it searches. */
function Condition(props: {
  readonly label: string;
  readonly values: readonly string[] | undefined;
}) {
  const values = props.values ?? [];
  if (values.length === 0) return null;
  return (
    <span data-slot="map-rule-cond">
      <span className="text-muted">{props.label} </span>
      <code className="font-mono text-ink-2">{values.join(" ")}</code>
    </span>
  );
}

function Rule(props: {
  readonly rule: MapPermissionRuleView;
  readonly ordinal: number;
}) {
  const { rule } = props;
  const any = [
    rule.kinds,
    rule.location === undefined ? undefined : [rule.location],
    rule.commands,
    rule.tools,
    rule.paths,
  ].every((values) => (values ?? []).length === 0);
  const deny = rule.action === "deny";
  return (
    <li
      data-slot="map-rule"
      data-action={rule.action}
      className={cx(
        "rule-l frame-t py-xs pl-sm break-words first:border-t-0",
        deny
          ? "border-line border-l-accent"
          : "border-line border-l-line-strong",
      )}
    >
      <div className="flex items-center gap-xs">
        <span className="font-mono text-sm text-muted">{props.ordinal}</span>
        <span
          data-slot="map-rule-action"
          className={cx(
            "text-sm font-bold tracking-wide uppercase",
            deny && "text-accent-ink",
          )}
        >
          {rule.action}
        </span>
        <Badge>{RULE_SOURCE[rule.from]}</Badge>
      </div>
      <p className="m-0 mt-3xs flex flex-wrap gap-x-md gap-y-3xs text-sm">
        {any ? <span className="text-muted">any request</span> : null}
        <Condition label="kinds" values={rule.kinds} />
        <Condition
          label="paths"
          values={rule.location === undefined ? undefined : [rule.location]}
        />
        <Condition label="command matches" values={rule.commands} />
        <Condition label="tool matches" values={rule.tools} />
        <Condition label="path matches" values={rule.paths} />
      </p>
      {rule.reason === undefined ? null : (
        <p className="m-0 mt-3xs text-sm text-muted">{rule.reason}</p>
      )}
    </li>
  );
}

/** The rules in order, open at first; a person may fold them away, and that survives a reload. */
function Rules(props: { readonly rules: readonly MapPermissionRuleView[] }) {
  const [open, setOpen] = useState(true);
  const { rules } = props;
  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      data-slot="disclosure"
      className="mt-xs"
    >
      <summary
        data-slot="disclosure-summary"
        className="w-fit cursor-pointer text-sm text-muted"
      >
        {`The ${plural(rules.length, "rule")}, in order`}
      </summary>
      <ol data-slot="map-rule-list" className="m-0 mt-xs list-none p-0">
        {rules
          .map((rule, ordinal) => ({ rule, n: ordinal + 1 }))
          .map(({ rule, n }) => (
            <Rule key={n} rule={rule} ordinal={n} />
          ))}
      </ol>
    </details>
  );
}

export function Permissions(props: {
  readonly permissions: MapPermissionsView;
}) {
  const { permissions } = props;
  const allow = permissions.rules.filter((r) => r.action === "allow").length;
  const deny = permissions.rules.length - allow;
  const layers = [
    permissions.machineReplaced
      ? "this machine replaced the runtime’s rules"
      : "",
    permissions.factoryReplaced
      ? "the factory replaced the rules before it"
      : "",
  ].filter((text) => text !== "");
  return (
    <StagePart title="Permissions">
      <p className="m-0 mt-xs text-sm">
        <strong>{permissions.default} by default</strong>
        <span className="text-muted">
          {`, then ${plural(permissions.rules.length, "rule")} (${allow} allow, ${deny} deny). A matching deny wins over any matching allow.`}
        </span>
      </p>
      <p className="m-0 mt-xs text-sm text-muted">
        The same policy answers for every stage of this factory: the runtime’s
        own, with the machine config’s and the factory’s overrides on top. Each
        decision an agent asked for is in the task timeline.
      </p>
      {layers.length > 0 ? (
        <p className="m-0 mt-xs text-sm">{layers.join("; ")}</p>
      ) : null}
      {permissions.rules.length > 0 ? (
        <Rules rules={permissions.rules} />
      ) : (
        <p className="m-0 mt-xs text-sm text-muted">
          No rule: the default answers every request.
        </p>
      )}
    </StagePart>
  );
}
