/** Payloads of the events of proof, whose shapes are in `src/proof/types.ts` (`docs/events.md`). */
import type {
  ProofAgentEvidenceIgnoredPayload,
  ProofEvidenceCollectedPayload,
  ProofPlanApprovedPayload,
  ProofPlanRecordedPayload,
  ProofTamperFlaggedPayload,
} from "../../proof/types.js";

export interface ProofPayloadMap {
  // --- proof (docs/proof.md): plans, approvals and evidence the runtime collected ---
  "proof.plan.recorded": ProofPlanRecordedPayload;
  "proof.plan.approved": ProofPlanApprovedPayload;
  "proof.agent_evidence.ignored": ProofAgentEvidenceIgnoredPayload;
  "proof.evidence.collected": ProofEvidenceCollectedPayload;
  "proof.tamper.flagged": ProofTamperFlaggedPayload;
}
