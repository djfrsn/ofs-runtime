/**
 * `roles/no-escalation`: the factory has a rule for high risk, and on this machine no stronger
 * reviewer is named for it (docs/review.md, "Risk tiers"). Such a review runs on the standard
 * model, so the person is told before a task meets the rule.
 */
import { BlueprintIndex } from "../exec/graph.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import type { MachineConfig, RoleMapping } from "../registry/config.js";
import { riskConfig } from "./risk.js";
import { machineRoles, workerRole } from "./roles.js";
import { rawReview } from "./settings.js";

/** The roles of the workers that review, each once. */
function reviewerRoles({ blueprint, workers }: EffectiveFactory): string[] {
  if (!blueprint) return [];
  const roles = new BlueprintIndex(blueprint)
    .allStages()
    .filter(({ ext }) => Boolean(rawReview(ext)))
    .flatMap(({ worker }) => {
      const reviewer = workers[worker];
      return (reviewer && workerRole(reviewer)) ?? [];
    });
  return [...new Set(roles)];
}

/** Whether any reviewer of the role has an `escalation`: one is enough for a review at high risk. */
const escalates = (mapping: RoleMapping) =>
  [mapping, ...(mapping.candidates ?? [])].some(
    ({ escalation }) => escalation !== undefined,
  );

/** One warning for each role that reviews and has no `escalation`, with the line to add. */
export function escalationDiagnostics(
  effective: EffectiveFactory,
  config: Pick<MachineConfig, "roles" | "harness">,
): Diagnostic[] {
  if (!riskConfig(effective).rules.some(({ tier }) => tier === "high"))
    return [];
  const mappings = machineRoles(config, effective);
  return reviewerRoles(effective).flatMap((role): Diagnostic[] => {
    const mapping = mappings[role];
    if (mapping === undefined || escalates(mapping)) return [];
    const { adapter, model } = mapping;
    const line = "escalation: { model: <a stronger model> }";
    const add =
      config.roles?.[role] === undefined
        ? `\`roles.${role}: { adapter: ${adapter}, model: ${model || "<model>"}, ${line} }\``
        : `\`${line}\` under \`roles.${role}\``;
    return [
      {
        code: "roles/no-escalation",
        severity: "warning",
        message: `The factory has a rule for high risk, and role \`${role}\` has no \`escalation\` on this machine: a change at high risk gets no stronger reviewer than any other. Add ${add} in the machine config ($OFS_HOME/config.yaml); see docs/review.md.`,
      },
    ];
  });
}
