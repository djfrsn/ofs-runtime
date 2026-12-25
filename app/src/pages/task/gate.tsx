/** The cards among what happened to a task: a gate that waits for a person, and what holds the task. */
import { timeText } from "../../kit/format.ts";
import {
  GateCard,
  GateOutput,
  GateText,
  HoldCard,
  HoldText,
} from "../../kit/gate-card.tsx";
import { Markdown } from "../../markdown.tsx";
import { AnswerForm } from "./answer-form.tsx";
import { NeedsDecision, useAsked } from "./blocked.tsx";
import { questionId } from "./question.ts";
import type { HoldData, OpenGateData, TaskData } from "./reads.ts";
import { ago, between, durationText } from "./words.ts";

/** Who is looking at the gate, and what they say (`ofs gate note`); nothing without a note. */
export const GateNote = ({
  gate: { note },
  now,
}: {
  readonly gate: OpenGateData;
  readonly now: string;
}) =>
  note !== undefined && (
    <GateText
      label={`${note.delegate ?? note.by} is looking at it · ${ago(note.at, now)}${note.stale ? " · stale" : ""}`}
      text={note.text}
    />
  );

/**
 * A gate that waits: what it asks, what its stage gave, and the form that answers it. What a worker
 * asked in the middle of its work stands on a card of its own over it, and is not said twice.
 */
export function OpenGate(props: {
  readonly gate: OpenGateData;
  readonly task: TaskData;
  readonly now: string;
}) {
  const { gate, task, now } = props;
  // The worker of the gate's stage, whom a note is for.
  const worker = task.stageVisits.findLast(
    ({ stage }) => stage === gate.stage,
  )?.worker;
  const asked = useAsked(task, gate);
  return (
    <div id={questionId(gate)}>
      {asked && <NeedsDecision worker={worker} gate={gate} />}
      <GateCard
        name={gate.gate}
        after={gate.stage}
        waiting={durationText(between(gate.openedAt, now))}
        since={timeText(gate.openedAt)}
      >
        {!asked && <GateText label="The gate asks" text={gate.question} />}
        {gate.presented.trim() !== "" && (
          <GateOutput from={gate.stage} more="Open full output">
            <Markdown text={gate.presented} />
          </GateOutput>
        )}
        <GateNote gate={gate} now={now} />
        <AnswerForm gate={gate} task={task} worker={worker} />
      </GateCard>
    </div>
  );
}

/** What holds the task, in the server's words, which name the command that lets it go on. */
export const Hold = ({ hold }: { readonly hold: HoldData }) => (
  <HoldCard title="The task is held">
    <HoldText>{hold.message}</HoldText>
  </HoldCard>
);
