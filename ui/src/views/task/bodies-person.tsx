/**
 * Human interventions: a gate answered (or an answer refused), a task cancelled, retried or
 * overridden by hand. Each shows the words as they were given, and who gave them: an answer by a
 * non-interactive operator (a script, a test, CI) is labelled "not a person", never a person.
 */
import { z } from "zod";
import { type BodyProps, PersonCard, Words } from "./event-parts.tsx";
import { Badge } from "../../kit/badge.tsx";
import { flag, lenient, named, pretty, text } from "./payload.ts";
import { actor } from "./task-format.ts";

const who = {
  by: text,
  channel: text,
  interactive: flag,
};

const cancelled = lenient(z.object({ ...who, reason: z.string().catch("") }));
const retried = lenient(
  z.object({ ...who, previousFailure: named, note: text }),
);
const override = lenient(
  z.object({
    ...who,
    text: z.string().catch(""),
    change: z.unknown().optional(),
  }),
);
const answered = lenient(
  z.object({ ...who, gate: named, choice: text, text, reason: named }),
);

function TaskCancelled(props: BodyProps) {
  const p = cancelled.parse(props.event.payload);
  return (
    <PersonCard
      title="Task cancelled"
      who={actor(p.by, p.channel, p.interactive)}
    >
      <Words>{p.reason}</Words>
    </PersonCard>
  );
}

function TaskRetried(props: BodyProps) {
  const p = retried.parse(props.event.payload);
  return (
    <PersonCard
      title="Task retried"
      who={actor(p.by, p.channel, p.interactive)}
    >
      <p className="m-0 mt-3xs text-sm text-muted">
        It had failed: {p.previousFailure}
      </p>
      {p.note === undefined ? null : <Words>{p.note}</Words>}
    </PersonCard>
  );
}

function TaskOverride(props: BodyProps) {
  const p = override.parse(props.event.payload);
  return (
    <PersonCard
      title="Task overridden by hand"
      who={actor(p.by, p.channel, p.interactive)}
    >
      <Words>{p.text}</Words>
      <pre
        data-slot="text-block"
        className="m-0 mt-2xs overflow-auto rounded-command frame border-line bg-command px-md py-sm font-mono text-sm whitespace-pre-wrap break-words"
      >
        {pretty(p.change)}
      </pre>
    </PersonCard>
  );
}

function GateAnswer(props: BodyProps) {
  const p = answered.parse(props.event.payload);
  const title =
    props.event.type === "gate.answered"
      ? `Gate ${p.gate} answered`
      : `Answer to gate ${p.gate} refused (${p.reason})`;
  const none = p.choice === undefined && p.text === undefined;
  return (
    <PersonCard title={title} who={actor(p.by, p.channel, p.interactive)}>
      {p.choice === undefined ? null : (
        <p className="m-0 mt-3xs flex items-center gap-xs">
          Answer
          <Badge tone="outline" mono>
            {p.choice}
          </Badge>
        </p>
      )}
      {p.text === undefined ? null : <Words>{p.text}</Words>}
      {none ? <p className="m-0 mt-3xs text-muted">(no words)</p> : null}
    </PersonCard>
  );
}

export const PERSON_BODIES = [
  ["task.cancelled", TaskCancelled],
  ["task.retried", TaskRetried],
  ["task.override", TaskOverride],
  ["gate.answered", GateAnswer],
  ["gate.answer_rejected", GateAnswer],
] as const;
