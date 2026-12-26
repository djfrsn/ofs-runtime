/** The answer an agent is given for a decision of the policy, and what is recorded of it. */
import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
} from "@agentclientprotocol/sdk";
import type { PolicyOwner } from "../model/permission-record.js";
import { decidingRule, type PermissionDecision } from "./permissions.js";

/** What is recorded of an answered request. */
export interface RecordedAnswer {
  decision: "allowed" | "denied";
  reason: string;
  /** The rule that decided (`decidingRule`); absent when none did. */
  rule?: string;
  /** Whose rule or default decided. */
  from?: PolicyOwner;
}

interface PermissionAnswer extends RecordedAnswer {
  response: RequestPermissionResponse;
}

/**
 * Answers with a one-time option only: an "always" answer would let later calls skip the policy.
 * An allowed request for which the agent offers no such option is refused.
 */
export function permissionAnswer(
  decision: PermissionDecision,
  options: RequestPermissionRequest["options"],
): PermissionAnswer {
  const once = options.find((o) => o.kind === "allow_once");
  if (decision.action === "allow" && once !== undefined)
    return answer("allowed", once.optionId, decision);
  const reject = options.find(
    (o) => o.kind === "reject_once" || o.kind === "reject_always",
  );
  if (decision.action === "deny")
    return answer("denied", reject?.optionId, decision);
  // The rule allowed it: no rule refused this request.
  return answer("denied", reject?.optionId, {
    action: "deny",
    reason: `${decision.reason}; but the agent offered no one-time allow option`,
  });
}

function answer(
  recorded: RecordedAnswer["decision"],
  optionId: string | undefined,
  decision: PermissionDecision,
): PermissionAnswer {
  const answered: PermissionAnswer = {
    decision: recorded,
    reason: decision.reason,
    from: decision.from ?? "runtime",
    response: {
      outcome:
        optionId === undefined
          ? { outcome: "cancelled" }
          : { outcome: "selected", optionId },
    },
  };
  const rule = decidingRule(decision);
  if (rule !== undefined) answered.rule = rule;
  return answered;
}
