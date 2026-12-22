/**
 * The bodies of the task's own lifecycle: created, completed, failed; stages and scopes entered
 * and left; sessions; errors; and the runtime's bookkeeping (steps, runners, visit counts), which
 * the timeline hides at first.
 */
import { z } from "zod";
import { Aside, type BodyProps, Reason, Title } from "./event-parts.tsx";
import { lenient, named, numbered, text, yes } from "./payload.ts";
import { shortSha } from "../../format.ts";

const created = lenient(
  z.object({ entryStage: text, risk: text, request: z.string().catch("") }),
);
const failed = lenient(z.object({ step: named, reason: text }));
const visitLimit = lenient(z.object({ visit: numbered, maxVisits: numbered }));
const errorPayload = lenient(z.object({ during: named, message: text }));
const workStopped = lenient(z.object({ during: named, reason: named }));
const stageStarted = lenient(
  z.object({
    visit: numbered,
    kind: z.string().catch(""),
    mode: text,
    session: text,
    baseCommit: text,
  }),
);
const stageEnded = lenient(z.object({ visit: numbered, headCommit: text }));
const scope = lenient(z.object({ scope: named }));
const session = lenient(
  z.object({ sessionKey: z.string().catch(""), replayed: yes }),
);
const step = lenient(z.object({ step: named, status: named }));
const runnerStarted = lenient(
  z.object({
    takeover: lenient(z.object({ previousRunner: text })),
  }),
);
const runnerStopped = lenient(z.object({ status: named }));

function TaskCreated(props: BodyProps) {
  const p = created.parse(props.event.payload);
  return (
    <>
      <Title>
        Task created
        {p.entryStage === undefined ? null : (
          <Aside> at stage {p.entryStage}</Aside>
        )}
        {p.risk === undefined ? null : <Aside> · declared risk {p.risk}</Aside>}
      </Title>
      <p
        data-slot="event-request"
        className="m-0 mt-3xs line-clamp-3 whitespace-pre-wrap break-words text-ink-2"
      >
        {p.request}
      </p>
    </>
  );
}

function TaskFailed(props: BodyProps) {
  const p = failed.parse(props.event.payload);
  return (
    <>
      <Title>
        Task failed<Aside> in {p.step}</Aside>
      </Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

function VisitLimit(props: BodyProps) {
  const p = visitLimit.parse(props.event.payload);
  return (
    <Title>
      Visit limit: {props.event.stage ?? "?"} would be visit {p.visit} of{" "}
      {p.maxVisits}
    </Title>
  );
}

function ErrorBody(props: BodyProps) {
  const p = errorPayload.parse(props.event.payload);
  return (
    <>
      <Title>Error during {p.during}</Title>
      <Reason>{p.message}</Reason>
    </>
  );
}

/** Work in flight that was stopped: the task was cancelled, or the runtime told to quit. */
function WorkStopped(props: BodyProps) {
  const p = workStopped.parse(props.event.payload);
  const why =
    p.reason === "quit"
      ? "the runtime was told to quit"
      : `the task was ${p.reason}`;
  return (
    <Title>
      Stopped during {p.during}
      <Aside> · {why}</Aside>
    </Title>
  );
}

function StageStarted(props: BodyProps) {
  const p = stageStarted.parse(props.event.payload);
  const parts = [
    `visit ${p.visit}`,
    p.kind,
    p.mode === "child" ? "child run" : "inline",
    p.session === "fresh" ? "fresh session" : null,
    p.baseCommit === undefined ? null : `base ${shortSha(p.baseCommit)}`,
  ].filter((part) => part !== null);
  return (
    <Title>
      Stage {props.event.stage ?? "?"} entered
      <Aside> · {parts.join(" · ")}</Aside>
    </Title>
  );
}

function StageEnded(props: BodyProps) {
  const p = stageEnded.parse(props.event.payload);
  const head =
    p.headCommit === undefined ? "" : ` · head ${shortSha(p.headCommit)}`;
  return (
    <Title>
      Stage {props.event.stage ?? "?"} ended
      <Aside>
        {" "}
        · visit {p.visit}
        {head}
      </Aside>
    </Title>
  );
}

function ScopeEntered(props: BodyProps) {
  return <Title>Scope {scope.parse(props.event.payload).scope} entered</Title>;
}

function ScopeLeft(props: BodyProps) {
  const p = scope.parse(props.event.payload);
  return <Title>Scope {p.scope} reached its end</Title>;
}

function SessionStarted(props: BodyProps) {
  const p = session.parse(props.event.payload);
  const replayed = p.replayed
    ? " (the conversation was replayed into a new session)"
    : "";
  return (
    <Title>
      Session started{replayed}
      <Aside mono> {p.sessionKey}</Aside>
    </Title>
  );
}

function SessionResumed(props: BodyProps) {
  const p = session.parse(props.event.payload);
  return (
    <Title>
      Session resumed<Aside mono> {p.sessionKey}</Aside>
    </Title>
  );
}

function StepCommitted(props: BodyProps) {
  const p = step.parse(props.event.payload);
  return (
    <Title>
      Step committed: {p.step}
      <Aside> → {p.status}</Aside>
    </Title>
  );
}

function RunnerStarted(props: BodyProps) {
  const p = runnerStarted.parse(props.event.payload);
  const took =
    p.takeover.previousRunner === undefined || p.takeover.previousRunner === ""
      ? ""
      : " (took over a stale lease)";
  return <Title>Runner started{took}</Title>;
}

function RunnerStopped(props: BodyProps) {
  const p = runnerStopped.parse(props.event.payload);
  return (
    <Title>
      Runner stopped<Aside> · {p.status}</Aside>
    </Title>
  );
}

function VisitCounted(props: BodyProps) {
  const p = visitLimit.parse(props.event.payload);
  return (
    <Title>
      Visit {p.visit} of {p.maxVisits} to {props.event.stage ?? "?"}
    </Title>
  );
}

function TaskCompleted() {
  return <Title>Task completed</Title>;
}

export const LIFECYCLE_BODIES = [
  ["task.created", TaskCreated],
  ["task.completed", TaskCompleted],
  ["task.failed", TaskFailed],
  ["visit.limit", VisitLimit],
  ["error", ErrorBody],
  ["work.stopped", WorkStopped],
  ["stage.started", StageStarted],
  ["stage.ended", StageEnded],
  ["scope.entered", ScopeEntered],
  ["scope.left", ScopeLeft],
  ["session.started", SessionStarted],
  ["session.resumed", SessionResumed],
  ["step.committed", StepCommitted],
  ["runner.started", RunnerStarted],
  ["runner.stopped", RunnerStopped],
  ["visit.counted", VisitCounted],
] as const;
