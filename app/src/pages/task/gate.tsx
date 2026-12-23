/** The cards among what happened to a task: a gate that waits for a person, and what holds the task. */
import { useState } from "react";
import { Command } from "../../kit/command.tsx";
import { TextArea } from "../../kit/field.tsx";
import { timeText } from "../../kit/format.ts";
import {
  AnswerCards,
  GateActions,
  GateCard,
  GateOutput,
  GateText,
  HoldActions,
  HoldCard,
  HoldLine,
  HoldText,
  LockedNote,
  NotBuiltButton,
  NotBuiltLink,
} from "../../kit/gate-card.tsx";
import { QuietMark } from "../../kit/record.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { Markdown } from "../../markdown.tsx";
import { acceptCommand, answerCommand, cancelCommand } from "./commands.ts";
import type { HoldData, OpenGateData, TaskData } from "./reads.ts";
import { CommandButton, IN_TERMINAL, READ_ONLY, short } from "./state.tsx";
import { ago, between, durationText } from "./words.ts";

/** A gate that waits: what it asks, what its stage gave, and the form that builds its answer. */
export function OpenGate(props: {
  readonly gate: OpenGateData;
  /** The worker of the gate's stage, whom a note is for. */
  readonly worker: string | undefined;
  readonly now: string;
}) {
  const { gate, worker, now } = props;
  const { answers = [], answerCommands } = gate;
  const [picked, setPicked] = useState(answers[0] ?? "");
  const [note, setNote] = useState("");
  const chosen = answers.includes(picked) ? picked : (answers[0] ?? "");
  // One command for each answer, in their order; one alone for a gate that takes any words.
  const command =
    answerCommands[Math.max(0, answers.indexOf(chosen))] ??
    `ofs answer ${gate.id}`;
  return (
    <GateCard
      name={gate.gate}
      after={gate.stage}
      waiting={durationText(between(gate.openedAt, now))}
      since={timeText(gate.openedAt)}
    >
      <GateText label="The gate asks" text={gate.question} />
      {gate.presented.trim() !== "" && (
        <GateOutput from={gate.stage} more="Open full output">
          <Markdown text={gate.presented} />
        </GateOutput>
      )}
      {gate.note !== undefined && (
        <GateText
          label={`${gate.note.delegate ?? gate.note.by} is looking at it · ${ago(gate.note.at, now)}${gate.note.stale ? " · stale" : ""}`}
          text={gate.note.text}
        />
      )}
      <AnswerCards
        label="Your answer"
        beside={<QuietMark icon="eye" text="Read only" />}
        choices={answers.map((value) => ({ value, label: value }))}
        value={chosen}
        onChange={setPicked}
      />
      <TextArea
        label={`Note to ${worker ?? "the worker"}`}
        rows={2}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="For example: ship it behind a flag."
        hint="It goes with the answer, as its text."
      />
      <GateActions>
        <NotBuiltButton
          icon={<RecordIcon name="back" />}
          text="Send back to…"
          about="send the task back to an earlier stage"
        />
        <NotBuiltButton
          look="primary"
          text="Answer"
          about="answer the gate from this page"
        />
      </GateActions>
      <Command look="quiet" command={answerCommand(command, note)} />
      <LockedNote text={READ_ONLY} />
    </GateCard>
  );
}

/** What holds the task, with the command that lets it go on. */
export function Hold(props: {
  readonly hold: HoldData;
  readonly task: TaskData;
}) {
  const { hold, task } = props;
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
        {task.stage !== undefined && <code>{task.stage}</code>}. Choose how it
        goes on.
      </HoldText>
      <HoldLine>
        <span>
          Factory digest <code>{short(hold.from)}</code> →{" "}
          <code>{short(hold.to)}</code>
        </span>
        <NotBuiltLink text="View changes" />
      </HoldLine>
      <HoldActions>
        <CommandButton
          look="primary"
          text="Continue on the new definition"
          title="Continue on the new definition"
          about={IN_TERMINAL}
          command={acceptCommand(task.id)}
        />
        <NotBuiltButton
          text="Keep the old definition for this task"
          about="go on under the files the task started with"
        />
        <CommandButton
          look="ghost"
          text="Cancel task"
          title="Cancel the task"
          about={IN_TERMINAL}
          command={cancelCommand(task.id)}
        />
      </HoldActions>
    </HoldCard>
  );
}
