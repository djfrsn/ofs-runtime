/**
 * Proof, review and scores: the proof plan and its criteria, the evidence collected for each, the
 * computed risk tier, the reviewer chosen or why review was skipped, and the judges' scores, each
 * marked "unvalidated" unless the scorer's agreement with a person's labels validated it.
 */
import { z } from "zod";
import type { EventView } from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";
import { Disclosure, TextBlock } from "../../kit/text.tsx";
import {
  Aside,
  type BodyProps,
  Code,
  PathList,
  Reason,
  Tag,
  Title,
} from "./event-parts.tsx";
import { LazyText } from "./lazy-text.tsx";
import {
  lenient,
  list,
  named,
  numbered,
  strings,
  text,
  textRef,
  yes,
} from "./payload.ts";
import { duration } from "./task-format.ts";

const score = lenient(
  z.object({
    scorer: named,
    label: named,
    score: numbered,
    passingScore: numbered,
    passed: yes,
    validated: yes,
    target: lenient(z.object({ kind: named, name: text })),
    reason: text,
    attempt: numbered,
  }),
);
const trial = lenient(
  z.object({
    configuration: named,
    task: named,
    trial: numbered,
    outcome: named,
    reason: text,
  }),
);
const risk = lenient(
  z.object({
    tier: named,
    mechanicalTier: named,
    declaredTier: z.string().catch("none"),
    modelTier: z.string().catch("none"),
    reasons: strings,
    reason: text,
  }),
);
const review = lenient(
  z.object({
    adapter: named,
    model: named,
    role: named,
    independence: named,
    author: named,
    authorAdapter: named,
    authorModel: named,
    escalated: yes,
    escalationMissing: yes,
  }),
);
const criterion = lenient(
  z.object({
    id: named,
    text: z.string().catch(""),
    proof: lenient(z.object({ type: z.string().catch("no proof") })),
  }),
);
const plan = lenient(
  z.object({
    plan: lenient(z.object({ criteria: list })),
    gate: named,
    commands: strings,
    choice: named,
    by: named,
  }),
);
const run = lenient(
  z.object({
    label: z.string().catch("run"),
    command: z.string().catch(""),
    exitCode: z.number().nullable().optional().catch(undefined),
    timedOut: yes,
    durationMs: z.number().catch(0),
    output: textRef,
  }),
);
const file = lenient(
  z.object({ path: named, mediaType: named, size: numbered }),
);
const evidence = lenient(
  z.object({
    criterion: named,
    status: z.string().catch("?"),
    type: z.string().catch("no proof"),
    text: z.string().catch(""),
    reason: text,
    runs: list,
    files: list,
  }),
);
const tamper = lenient(
  z.object({ file: named, change: named, criterion: named }),
);
const ignored = lenient(z.object({ keys: strings }));

function ScoreRecorded(props: BodyProps) {
  const p = score.parse(props.event.payload);
  const on =
    p.target.name === undefined
      ? p.target.kind
      : `${p.target.kind} ${p.target.name}`;
  return (
    <>
      <Title>
        Score {p.scorer}: {p.label}
        <Aside>
          {" "}
          · {p.score} (passing ≥ {p.passingScore}) ·{" "}
          {p.passed ? "pass" : "fail"} · on {on}
        </Aside>
        <Tag tone={p.validated ? "neutral" : "accent"}>
          {p.validated ? "validated" : "unvalidated"}
        </Tag>
      </Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

function ScoreRejected(props: BodyProps) {
  const p = score.parse(props.event.payload);
  return (
    <>
      <Title>
        Judge answer rejected for {p.scorer}
        <Aside> · attempt {p.attempt}</Aside>
      </Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

function ScoreFailed(props: BodyProps) {
  const p = score.parse(props.event.payload);
  return (
    <>
      <Title>No score from {p.scorer}</Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

function TrialEnded(props: BodyProps) {
  const p = trial.parse(props.event.payload);
  return (
    <>
      <Title>
        Benchmark trial {p.configuration} / {p.task} #{p.trial}: {p.outcome}
      </Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

function RiskComputed(props: BodyProps) {
  const p = risk.parse(props.event.payload);
  return (
    <>
      <Title>
        Risk tier {p.tier}
        <Aside>
          {" "}
          · mechanical {p.mechanicalTier} · declared {p.declaredTier} · from
          outputs {p.modelTier}
        </Aside>
      </Title>
      {p.reasons.length > 0 ? (
        <ul className="m-0 mt-3xs pl-lg text-sm">
          {p.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      ) : null}
    </>
  );
}

function ReviewAssigned(props: BodyProps) {
  const p = review.parse(props.event.payload);
  return (
    <>
      <Title>
        Reviewer {p.adapter} / {p.model}
        <Aside> · role {p.role}</Aside>
        <Tag tone="neutral">{p.independence}</Tag>
      </Title>
      <p className="m-0 mt-3xs text-sm">
        Author {p.author} on {p.authorAdapter} / {p.authorModel}
        {p.escalated ? " · escalated for high risk" : ""}
        {p.escalationMissing
          ? " · no escalation model is set on this machine"
          : ""}
      </p>
    </>
  );
}

function ReviewSkipped(props: BodyProps) {
  const p = risk.parse(props.event.payload);
  return (
    <>
      <Title>
        Review skipped<Aside> · risk {p.tier}</Aside>
      </Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

function PlanRecorded(props: BodyProps) {
  const p = plan.parse(props.event.payload);
  const criteria = p.plan.criteria.map((raw) => criterion.parse(raw));
  return (
    <>
      <Title>
        Proof plan recorded
        <Aside>
          {" "}
          · {plural(criteria.length, "criterion", "criteria")} · approved at
          gate {p.gate}
        </Aside>
      </Title>
      <ul className="m-0 mt-3xs list-none p-0">
        {criteria.map((c) => (
          <li key={c.id}>
            <span className="font-mono font-semibold">{c.id}</span> {c.text}
            <span className="text-sm text-muted"> · {c.proof.type}</span>
          </li>
        ))}
      </ul>
      {p.commands.length > 0 ? (
        <Disclosure summary="Commands the runtime will run">
          <TextBlock>{p.commands.join("\n")}</TextBlock>
        </Disclosure>
      ) : null}
    </>
  );
}

function PlanApproved(props: BodyProps) {
  const p = plan.parse(props.event.payload);
  return (
    <Title>
      Proof plan approved
      <Aside>
        {" "}
        · gate {p.gate} · {p.choice} by {p.by}
      </Aside>
    </Title>
  );
}

function EvidenceIgnored(props: BodyProps) {
  const p = ignored.parse(props.event.payload);
  return (
    <>
      <Title>Evidence written by the agent was ignored</Title>
      <p className="m-0 mt-3xs font-mono text-sm">{p.keys.join(", ")}</p>
    </>
  );
}

function Runs(props: {
  readonly event: EventView;
  readonly taskId: string;
  readonly runs: readonly unknown[];
}) {
  if (props.runs.length === 0) return null;
  const read = props.runs.map((raw, index) => ({ index, run: run.parse(raw) }));
  return (
    <ul className="m-0 mt-3xs list-none p-0">
      {read.map(({ index, run: r }) => {
        const exit =
          r.exitCode === null
            ? "no exit code"
            : `exit ${r.exitCode ?? "undefined"}`;
        const timed = r.timedOut ? ", timed out" : "";
        return (
          <li key={`run-${index}`} className="mt-3xs">
            <span className="font-mono text-sm">{r.label}</span>{" "}
            <Code>{r.command}</Code>
            <span className="text-sm text-muted">
              {" "}
              {exit}
              {timed} · {duration(r.durationMs)}
            </span>
            {r.output === undefined ? null : (
              <div className="flex flex-wrap items-center gap-x-sm">
                <LazyText
                  taskId={props.taskId}
                  eventId={props.event.id}
                  at={`payload.runs.${index}.output`}
                  label="output"
                  textRef={r.output}
                />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function EvidenceCollected(props: BodyProps) {
  const p = evidence.parse(props.event.payload);
  const files = p.files.map((raw) => file.parse(raw));
  return (
    <>
      <Title>
        Criterion {p.criterion}: {p.status.replace("_", " ")}
        <Aside> · {p.type}</Aside>
      </Title>
      {p.text === "" ? null : (
        <p className="m-0 mt-3xs break-words">{p.text}</p>
      )}
      <Reason>{p.reason}</Reason>
      <Runs event={props.event} taskId={props.context.taskId} runs={p.runs} />
      {files.length > 0 ? (
        <PathList>
          {files.map((f) => (
            <li key={f.path}>
              {f.path} ({f.mediaType}, {f.size} bytes)
            </li>
          ))}
        </PathList>
      ) : null}
    </>
  );
}

function TamperFlagged(props: BodyProps) {
  const p = tamper.parse(props.event.payload);
  return (
    <Title>
      Tamper flag: test file {p.file} {p.change}
      <Aside> · criterion {p.criterion}</Aside>
    </Title>
  );
}

export const PROOF_BODIES = [
  ["score.recorded", ScoreRecorded],
  ["score.rejected", ScoreRejected],
  ["score.failed", ScoreFailed],
  ["bench.trial.ended", TrialEnded],
  ["risk.computed", RiskComputed],
  ["review.assigned", ReviewAssigned],
  ["review.skipped", ReviewSkipped],
  ["proof.plan.recorded", PlanRecorded],
  ["proof.plan.approved", PlanApproved],
  ["proof.agent_evidence.ignored", EvidenceIgnored],
  ["proof.evidence.collected", EvidenceCollected],
  ["proof.tamper.flagged", TamperFlagged],
] as const;
