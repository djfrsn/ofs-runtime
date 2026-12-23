/**
 * The Evidence view of a task: what shows that it did what was asked. The proofs collected under
 * its proof plan, the acceptance criteria with what is known of each, the decisions its implementer
 * recorded, and whether the task's tables are what its log says.
 */
import { Criteria } from "./criteria.tsx";
import type { EvidenceData } from "./evidence-reads.ts";
import type { TaskData } from "./reads.ts";

export function EvidenceView(props: {
  readonly task: TaskData;
  readonly evidence: EvidenceData;
  readonly now: string;
}) {
  return <Criteria evidence={props.evidence} now={props.now} level={2} />;
}
