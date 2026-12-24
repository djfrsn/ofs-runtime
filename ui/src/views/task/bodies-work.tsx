/**
 * The work of a stage: agent turns (asked and answered, with tokens and cost, the reply's first
 * line, and the prompt and reply on demand), permission decisions, checks with their output on
 * demand, outputs accepted or rejected, commits with their paths, and the documents a stage
 * attached to the task. A cost no turn reported says "cost not reported", never $0.00.
 */
import { z } from "zod";
import type { EventView } from "../../../../src/ui/server/api-types.ts";
import {
  Aside,
  type BodyProps,
  Code,
  PathList,
  Reason,
  Title,
} from "./event-parts.tsx";
import { LazyText, Preview } from "./lazy-text.tsx";
import {
  count,
  lenient,
  named,
  numbered,
  pretty,
  strings,
  text,
  textRef,
  yes,
} from "./payload.ts";
import {
  byteSize,
  duration,
  money,
  plural,
  shortSha,
  tokens,
} from "../../format.ts";
import { Disclosure, TextBlock } from "../../kit/text.tsx";

const usage = lenient(
  z.object({
    inputTokens: count,
    outputTokens: count,
    costUsd: count,
    estimatedCostUsd: count,
  }),
);
const turn = lenient(
  z.object({
    kind: z.string().catch("stage"),
    gate: named,
    attempt: numbered,
    afterGate: text,
    toolCalls: z.number().catch(0),
    usage,
    prompt: textRef,
    reply: textRef,
  }),
);
const configured = lenient(
  z.object({
    sessionKey: z.string().catch(""),
    action: text,
    configured: z.boolean().optional().catch(undefined),
  }),
);
const permission = lenient(
  z.object({
    decision: text,
    toolKind: named,
    command: text,
    tool: text,
    reason: text,
  }),
);
const check = lenient(
  z.object({
    name: named,
    checkedCommit: text,
    passed: yes,
    timedOut: yes,
    exitCode: z.number().nullable().optional().catch(undefined),
    durationMs: z.number().catch(0),
    attempt: count,
    command: z.string().catch(""),
    output: textRef,
  }),
);
const outputs = lenient(
  z.object({
    attempt: numbered,
    outputs: z.unknown().optional(),
    reason: text,
  }),
);
const committed = lenient(
  z.object({
    repository: named,
    commit: text,
    paths: strings,
    pathCount: count,
  }),
);

const prepared = lenient(
  z.object({
    baseCommit: text,
    from: text,
    repos: z
      .array(lenient(z.object({ repository: named, baseCommit: text })))
      .catch([]),
  }),
);

const attached = lenient(
  z.object({
    name: named,
    title: text,
    kind: named,
    size: count,
    version: numbered,
    by: lenient(z.object({ kind: named, stage: named, visit: numbered })),
  }),
);

const notFound = lenient(z.object({ paths: strings }));

/** A document attached to the task: a spec, a design or a mock-up (docs/execution.md). */
function DocumentAttached(props: BodyProps) {
  const p = attached.parse(props.event.payload);
  const who =
    p.by.kind === "person"
      ? "a person"
      : `stage ${p.by.stage}, visit ${p.by.visit}`;
  return (
    <>
      <Title>
        Document {p.name} attached
        <Aside>
          {` · version ${p.version} · ${p.kind} · ${byteSize(p.size ?? 0)} · by ${who}`}
        </Aside>
      </Title>
      <Reason>{p.title}</Reason>
    </>
  );
}

/** A file the stage declared and never wrote: logged, and no error. */
function DocumentNotFound(props: BodyProps) {
  const p = notFound.parse(props.event.payload);
  return (
    <>
      <Title>
        {`${plural(p.paths.length, "declared document")} not written by this stage`}
        <Aside> · x-ofs.documents · not an error</Aside>
      </Title>
      <PathList>
        {p.paths.map((path) => (
          <li key={path}>{path}</li>
        ))}
      </PathList>
    </>
  );
}

const refused = lenient(z.object({ path: named, reason: text }));

/** A file a command stage listed that broke a rule: left out, and the task went on. */
function DocumentRefused(props: BodyProps) {
  const p = refused.parse(props.event.payload);
  return (
    <>
      <Title>
        Document {p.path} not attached
        <Aside> · x-ofs.documents · the task goes on</Aside>
      </Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

/** What a turn is about: the gate it decides, the edge it picks, the judgement, or its stage. */
function turnAbout(kind: string, gate: string, stage: string | undefined) {
  if (kind === "gate") return `decides gate ${gate}`;
  if (kind === "edge") return "picks an edge";
  if (kind === "judge") return "judges";
  return `stage ${stage ?? "?"}`;
}

/** The worker, adapter and model of a turn, as the envelope records them. */
function turnWho(event: EventView): string {
  const on =
    event.adapter !== undefined && event.model !== undefined
      ? `${event.adapter} / ${event.model}`
      : (event.model ?? event.adapter);
  return [event.worker ?? "?", on]
    .filter((part) => part !== undefined)
    .join(" · ");
}

/**
 * The reasoning level the agent reported for a returned turn and who decided it; a turn whose
 * agent reported none, or one logged before the runtime recorded it, says "not reported".
 */
function turnEffort(event: EventView): string {
  const r = event.reasoning;
  return `effort ${r === undefined ? "not reported" : `${r.level} (${r.source})`}`;
}

function Usage(props: { readonly usage: z.infer<typeof usage> }) {
  const u = props.usage;
  const counted =
    u.inputTokens !== undefined || u.outputTokens !== undefined
      ? `${tokens(u.inputTokens ?? null)} in / ${tokens(u.outputTokens ?? null)} out · `
      : "";
  return (
    <>
      {counted}
      {u.costUsd !== undefined ? (
        <span data-slot="cost-value" className="font-semibold text-ink-2">
          {money(u.costUsd)}
        </span>
      ) : u.estimatedCostUsd !== undefined ? (
        // An estimate is marked as one: it is not a cost the adapter reported.
        <span
          data-slot="cost-value"
          data-estimated="true"
          className="font-semibold text-ink-2"
          title="estimated from the turn's tokens and the model's price; the adapter reported no cost"
        >
          ~{money(u.estimatedCostUsd)} estimated
        </span>
      ) : (
        <span data-slot="cost-value" data-missing="true" className="italic">
          cost not reported
        </span>
      )}
    </>
  );
}

/**
 * What became of the session: opened, loaded, or kept with a level the agent changed; and when
 * selecting its settings failed (`configured: false`), that it did.
 */
function sessionHow(
  action: string | undefined,
  settled: boolean | undefined,
): string {
  if (action === "reuse") return "kept, level changed";
  const how = action === "load" ? "loaded" : "opened";
  return settled === false ? `${how}, configuring it failed` : how;
}

/** A session opened, loaded or kept for a turn, and the level its agent reported for it. */
function SessionConfigured(props: BodyProps) {
  const p = configured.parse(props.event.payload);
  return (
    <>
      <Title>
        Session {sessionHow(p.action, p.configured)}
        <Aside mono> {p.sessionKey}</Aside>
      </Title>
      <p className="m-0 mt-3xs text-sm text-muted">
        {turnWho(props.event)} · {turnEffort(props.event)}
      </p>
    </>
  );
}

function TurnStarted(props: BodyProps) {
  const p = turn.parse(props.event.payload);
  return (
    <>
      <Title>
        Agent turn asked · {turnAbout(p.kind, p.gate, props.event.stage)}
        <Aside> · attempt {p.attempt}</Aside>
      </Title>
      <p className="m-0 mt-3xs text-sm text-muted">
        {turnWho(props.event)} · the reply is logged when the turn returns
      </p>
    </>
  );
}

function TurnCompleted(props: BodyProps) {
  const { event, context } = props;
  const p = turn.parse(event.payload);
  return (
    <>
      <Title>
        Agent turn · {turnAbout(p.kind, p.gate, event.stage)}
        <Aside> · attempt {p.attempt}</Aside>
        {p.afterGate === undefined ? null : (
          <Aside> · after gate {p.afterGate}</Aside>
        )}
      </Title>
      <p className="m-0 mt-3xs text-sm text-muted">
        {turnWho(event)} · {turnEffort(event)} ·{" "}
        {plural(p.toolCalls, "tool call")} · <Usage usage={p.usage} />
      </p>
      {p.reply === undefined ? null : <Preview textRef={p.reply} />}
      <div className="mt-3xs flex flex-wrap items-center gap-x-sm">
        <LazyText
          taskId={context.taskId}
          eventId={event.id}
          at="payload.prompt"
          label="prompt"
          textRef={p.prompt}
        />
        <LazyText
          taskId={context.taskId}
          eventId={event.id}
          at="payload.reply"
          label="reply"
          textRef={p.reply}
        />
      </div>
    </>
  );
}

function PermissionDecided(props: BodyProps) {
  const p = permission.parse(props.event.payload);
  return (
    <>
      <Title>
        {p.decision === "denied" ? "Permission denied" : "Permission allowed"}
        <Aside>
          {" "}
          · {p.toolKind}
          {p.decision === "denied" && p.reason !== undefined
            ? ` · ${p.reason}`
            : ""}
        </Aside>
      </Title>
      <Code>{p.command ?? p.tool ?? ""}</Code>
    </>
  );
}

function checkResult(p: z.infer<typeof check>): string {
  if (p.passed) return "passed";
  return p.timedOut ? "timed out" : "failed";
}

function CheckRan(props: BodyProps) {
  const { event, context } = props;
  const p = check.parse(event.payload);
  const what = event.type === "bench.check.ran" ? "Benchmark check" : "Check";
  const exit =
    p.exitCode === null
      ? "no exit code"
      : `exit code ${p.exitCode ?? "undefined"}`;
  const attempt = p.attempt === undefined ? "" : ` · attempt ${p.attempt}`;
  return (
    <>
      <Title>
        {what} {p.name} {checkResult(p)}
        <Aside>
          {" "}
          · {exit} · {duration(p.durationMs)}
          {attempt}
          {p.checkedCommit ? ` · commit ${p.checkedCommit.slice(0, 12)}` : ""}
        </Aside>
      </Title>
      <Code>{p.command}</Code>
      {p.output === undefined ? null : (
        <div className="mt-3xs flex flex-wrap items-center gap-x-sm">
          <LazyText
            taskId={context.taskId}
            eventId={event.id}
            at="payload.output"
            label="output"
            textRef={p.output}
          />
        </div>
      )}
    </>
  );
}

function OutputAccepted(props: BodyProps) {
  const p = outputs.parse(props.event.payload);
  return (
    <>
      <Title>
        Outputs accepted<Aside> · attempt {p.attempt}</Aside>
      </Title>
      <Disclosure summary="Outputs">
        <TextBlock mono>{pretty(p.outputs)}</TextBlock>
      </Disclosure>
    </>
  );
}

function OutputRejected(props: BodyProps) {
  const p = outputs.parse(props.event.payload);
  return (
    <>
      <Title>
        Output rejected<Aside> · attempt {p.attempt}</Aside>
      </Title>
      <Reason>{p.reason}</Reason>
    </>
  );
}

/** At most this many paths of a commit are listed; the raw event has the rest. */
const PATHS_SHOWN = 12;

function WorkspaceCommitted(props: BodyProps) {
  const p = committed.parse(props.event.payload);
  const total = p.pathCount ?? p.paths.length;
  const listed = p.paths.slice(0, PATHS_SHOWN);
  return (
    <>
      <Title>
        Committed {plural(total, "file")} in {p.repository}
        <Aside> as </Aside>
        <span className="font-mono">{shortSha(p.commit)}</span>
      </Title>
      <PathList>
        {listed.map((path) => (
          <li key={path}>{path}</li>
        ))}
        {p.paths.length > PATHS_SHOWN ? (
          <li className="text-muted">
            … {p.paths.length - PATHS_SHOWN} more listed in the raw event
          </li>
        ) : null}
        {total > p.paths.length ? (
          <li data-slot="cut-mark" className="text-muted">
            {total - p.paths.length} more not listed in the log
          </li>
        ) : null}
      </PathList>
    </>
  );
}

/** The worktrees of the task and the base commit of each, as the runtime logged them. */
function WorkspacePrepared(props: BodyProps) {
  const p = prepared.parse(props.event.payload);
  const single = p.repos.length === 0 && p.baseCommit ? p.baseCommit : null;
  return (
    <>
      <Title>
        Workspace prepared
        {single ? (
          <>
            <Aside> from base </Aside>
            <span className="font-mono">{shortSha(single)}</span>
          </>
        ) : null}
        {p.repos.length === 0 && !single ? (
          <Aside> as a plain folder</Aside>
        ) : null}
        {p.from === "stage.started" ? (
          <Aside> (base taken from the first stage start)</Aside>
        ) : null}
      </Title>
      {p.repos.length > 0 ? (
        <PathList>
          {p.repos.map((r) => (
            <li key={r.repository}>
              {r.repository} from base{" "}
              <span className="font-mono">{shortSha(r.baseCommit)}</span>
            </li>
          ))}
        </PathList>
      ) : null}
    </>
  );
}

export const WORK_BODIES = [
  ["session.configured", SessionConfigured],
  ["turn.started", TurnStarted],
  ["turn.completed", TurnCompleted],
  ["permission.decided", PermissionDecided],
  ["check.ran", CheckRan],
  ["bench.check.ran", CheckRan],
  ["output.accepted", OutputAccepted],
  ["output.rejected", OutputRejected],
  ["workspace.committed", WorkspaceCommitted],
  ["workspace.prepared", WorkspacePrepared],
  ["document.attached", DocumentAttached],
  ["document.not_found", DocumentNotFound],
  ["document.refused", DocumentRefused],
] as const;
