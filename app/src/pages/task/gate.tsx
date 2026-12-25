/** The cards among what happened to a task: a gate that waits for a person, and what holds the task. */
import { timeText } from "../../kit/format.ts";
import {
  GateCard,
  GateOutput,
  GateText,
  HoldActions,
  HoldCard,
  HoldLine,
  HoldText,
  NotBuiltButton,
  NotBuiltLink,
} from "../../kit/gate-card.tsx";
import { Markdown } from "../../markdown.tsx";
import { AnswerForm } from "./answer-form.tsx";
import { NeedsDecision, useAsked } from "./blocked.tsx";
import { acceptCommand } from "./commands.ts";
import { questionId } from "./question.ts";
import type { HoldData, OpenGateData, TaskData } from "./reads.ts";
import { ActButton, CancelButton, TaskActRefused, useTaskAct } from "./act.tsx";
import { short } from "./state.tsx";
import { ago, between, durationText } from "./words.ts";
import { StageName } from "../../kit/stage-name.tsx";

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

/** What holds the task, with the command that lets it go on. */
export function Hold(props: {
  readonly hold: HoldData;
  readonly task: TaskData;
}) {
  const { hold, task } = props;
  const acting = useTaskAct(task);
  if (hold.kind !== "factory-changed")
    return (
      <HoldCard title="The task is held">
        <HoldText>{hold.message}</HoldText>
      </HoldCard>
    );
  return (
    <HoldCard title="The factory changed after this task started">
      <HoldText>
        This task started on the old definition, so it stopped
        {task.stage === undefined ? "" : " before "}
        {task.stage !== undefined && <StageName id={task.stage} />}. Choose how
        it goes on.
      </HoldText>
      <HoldLine>
        <span>
          Factory digest <code>{short(hold.from)}</code> →{" "}
          <code>{short(hold.to)}</code>
        </span>
        <NotBuiltLink text="View changes" />
      </HoldLine>
      <HoldActions>
        <ActButton
          acting={acting}
          act={{ act: "accept" }}
          look="primary"
          text="Continue on the new definition"
          title="Continue on the new definition"
          command={acceptCommand(task.id)}
        />
        <NotBuiltButton
          text="Keep the old definition for this task"
          about="go on under the files the task started with"
        />
        <CancelButton task={task} acting={acting} />
      </HoldActions>
      <TaskActRefused acting={acting} />
    </HoldCard>
  );
}
