/**
 * The proofs of a task under its proof plan: a row for each criterion that has one, with its runs,
 * their output in place, a notice of a test that changed, and the files that were kept.
 */
import { useId, useState } from "react";
import {
  ProofFile,
  ProofFlag,
  ProofLine,
  ProofOff,
  ProofOutputSwitch,
  ProofRow,
  ProofRun,
  ProofRuns,
  ProofsCard,
  ProofsWay,
  ProofText,
} from "../../kit/proofs.tsx";
import { MarkdownLine } from "../../markdown.tsx";
import { firstLine } from "./criteria-view.ts";
import { under } from "./depth-reads.ts";
import type {
  EvidenceData,
  ProofData,
  ProofRunData,
} from "./evidence-reads.ts";
import {
  fileFacts,
  fileKind,
  keptName,
  notProvenWords,
  type Proven,
  proofName,
  provenOf,
  redGreen,
  runWords,
  shortCommit,
  statusWords,
} from "./evidence-words.ts";
import type { TaskData } from "./reads.ts";
import { useEventText } from "./visit-reads.ts";

/** A run whose output the log kept. */
const kept = (run: ProofRunData) => run.output.event !== "";

/** What one run wrote, read when it is opened. */
function Output(props: { readonly task: string; readonly run: ProofRunData }) {
  const { task, run } = props;
  const { text, note } = useEventText(
    task,
    run.output.event,
    run.output.path,
    true,
  );
  // A command that wrote nothing has no text to show, and the page says so.
  const nothing = text === "";
  return (
    <ProofText
      label={`${run.label} · ${run.command}`}
      text={nothing ? undefined : text}
      note={nothing ? "It wrote nothing." : note}
    />
  );
}

/** The runs of a proof on their line, and under it what they wrote once that is opened. */
function Runs(props: { readonly task: string; readonly one: Proven }) {
  const { task, one } = props;
  const { runs } = one.proof;
  const [open, setOpen] = useState(false);
  const id = useId();
  const read = runs.filter(kept);
  if (runs.length === 0) return null;
  return (
    <>
      <ProofRuns
        end={
          read.length > 0 && (
            <ProofOutputSwitch
              open={open}
              onOpenChange={setOpen}
              controls={id}
              about={`the proof of: ${firstLine(one.text)}`}
            />
          )
        }
      >
        {runs.map((run) => (
          <ProofRun key={`${run.label}/${run.commit}`} {...runWords(run)} />
        ))}
      </ProofRuns>
      <div id={id} hidden={!open}>
        {open &&
          read.map((run) => (
            <Output key={`${run.label}/${run.commit}`} task={task} run={run} />
          ))}
      </div>
    </>
  );
}

/** A test of the proof that the task changed after the proof's base: flagged, and not failed. */
function Tamper(props: { readonly proof: ProofData }) {
  const { proof } = props;
  return proof.tamper.map((one) => (
    <ProofFlag
      key={one.file}
      title="Test file changed after the proof · flagged, not failed"
      action={
        <ProofOff text="View change" about={`what changed in ${one.file}`} />
      }
    >
      <code>{one.file}</code> was {one.change}
      {proof.baseCommit !== undefined && (
        <>
          {" "}
          after the base commit <code>{shortCommit(proof.baseCommit)}</code>
        </>
      )}
      .
    </ProofFlag>
  ));
}

/** The mark of a row: how the proof stands, and for one that passed by a picture, what it is. */
function iconOf({ status, type }: ProofData) {
  if (status === "failed") return "cross";
  if (status === "needs_human") return "person";
  if (status !== "passed") return "clock";
  if (type === "screenshot") return "eye";
  return type === "video" ? "play" : "check";
}

function Proof(props: { readonly task: string; readonly one: Proven }) {
  const { task, one } = props;
  const { proof } = one;
  const status = statusWords(proof);
  return (
    <ProofRow
      id={one.id}
      criterion={<MarkdownLine text={firstLine(one.text)} />}
      name={proofName(proof)}
      icon={iconOf(proof)}
    >
      <Runs task={task} one={one} />
      {status !== undefined && (
        <ProofLine tone={status.tone} pill={status.pill}>
          {status.text}
        </ProofLine>
      )}
      <Tamper proof={proof} />
      {proof.files.map((file) => (
        <ProofFile
          key={file.path}
          kind={fileKind(file.mediaType)}
          mediaType={file.mediaType}
          path={file.path}
          name={keptName(file.path, one.id)}
          facts={fileFacts(file)}
        >
          <ProofOff text="Open full size" about={keptName(file.path, one.id)} />
        </ProofFile>
      ))}
    </ProofRow>
  );
}

const LEAD = {
  title: "Red → green",
  text: "each test failed before the change and passes after it",
};

/** The card of the proofs, and under it what the plan leaves out and the way to the sheet. */
export function Proofs(props: {
  readonly task: TaskData;
  readonly evidence: EvidenceData;
}) {
  const { task, evidence } = props;
  const proven = provenOf(evidence);
  return (
    <>
      {proven.length > 0 && (
        <ProofsCard
          label="The proofs, one for each criterion"
          lead={redGreen(evidence) ? LEAD : undefined}
        >
          {proven.map((one) => (
            <Proof key={one.id} task={task.id} one={one} />
          ))}
        </ProofsCard>
      )}
      {evidence.notProven.length > 0 && (
        <ProofLine tone="warn" pill="Not in the plan">
          The plan proves nothing for {notProvenWords(evidence)}.
        </ProofLine>
      )}
      {evidence.sheet && (
        <ProofsWay
          text="Open the evidence sheet"
          href={under(task.id, "sheet")}
          note="One page with every proof and the pictures that were kept."
        />
      )}
    </>
  );
}
