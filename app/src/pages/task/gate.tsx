/** The cards among what happened to a task: a gate that waits for a person, and what holds the task. */
import { useState } from "react";
import { Command } from "../../kit/command.tsx";
import { timeText } from "../../kit/format.ts";
import {
  GateCard,
  GateOutput,
  GateText,
  HoldActions,
  HoldCard,
  HoldLine,
  HoldText,
  LockedForm,
  NotBuiltButton,
  NotBuiltLink,
  Segments,
} from "../../kit/gate-card.tsx";
import { Markdown } from "../../markdown.tsx";
import { acceptCommand, cancelCommand } from "./commands.ts";
import type { HoldData, OpenGateData, TaskData } from "./reads.ts";
import { CommandButton, IN_TERMINAL, READ_ONLY, short } from "./state.tsx";
import { ago, between, durationText } from "./words.ts";

/** A gate that waits: what it asks, what its stage gave, and the command that answers it. */
export function OpenGate(props: {
  readonly gate: OpenGateData;
  readonly now: string;
}) {
  const { gate, now } = props;
  const { answers = [], answerCommands } = gate;
  const [picked, setPicked] = useState(answers[0] ?? "");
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
      <LockedForm title="Your answer" note={READ_ONLY}>
        {answers.length > 1 && (
          <Segments
            label="Your answer"
            options={answers}
            value={chosen}
            onChange={setPicked}
          />
        )}
        <Command look="quiet" command={command} />
      </LockedForm>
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
