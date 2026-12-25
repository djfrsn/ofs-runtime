/**
 * The Evidence view of a task: what shows that it did what was asked. The proofs collected under
 * its proof plan, the acceptance criteria with what is known of each, the decisions its implementer
 * recorded, and whether the task's tables are what its log says.
 */
import { DecisionRow, EvidenceSection, ProofsCard } from "../../kit/proofs.tsx";
import { Criteria } from "./criteria.tsx";
import { Integrity } from "./evidence-integrity.tsx";
import { Proofs } from "./evidence-proofs.tsx";
import type { EvidenceData } from "./evidence-reads.ts";
import { decisionFacts, proofsNote } from "./evidence-words.ts";
import type { TaskData } from "./reads.ts";

/** The decisions the task's stages recorded, in the grammar of the criteria's card. */
function Decisions({ evidence }: { readonly evidence: EvidenceData }) {
  const { decisions } = evidence;
  if (decisions.length === 0) return null;
  const open = decisions.filter((one) => one.changedBy === undefined).length;
  return (
    <EvidenceSection
      title="Decisions"
      note={`${decisions.length} recorded · ${open} in force`}
    >
      <ProofsCard label="The decisions that were recorded">
        {decisions.map((one) => (
          <DecisionRow
            key={one.id}
            id={one.id}
            chosen={one.chosen}
            facts={decisionFacts(one)}
            replaced={one.changedBy !== undefined}
          />
        ))}
      </ProofsCard>
    </EvidenceSection>
  );
}

export function EvidenceView(props: {
  readonly task: TaskData;
  readonly evidence: EvidenceData;
  readonly now: string;
}) {
  const { task, evidence, now } = props;
  return (
    <>
      {evidence.plan === null ? (
        // A task under no proof plan: its criteria, and nothing is said of proofs.
        <Criteria task={task} evidence={evidence} now={now} level={2} />
      ) : (
        <EvidenceSection title="Proofs" note={proofsNote(evidence)}>
          <Proofs task={task} evidence={evidence} />
          <Criteria task={task} evidence={evidence} now={now} level={3} />
        </EvidenceSection>
      )}
      <Decisions evidence={evidence} />
      <EvidenceSection title="Integrity">
        <Integrity task={task} now={now} />
      </EvidenceSection>
    </>
  );
}
