/**
 * The form that answers a gate. A session that may answer sends it from here; one that may not has
 * the same form switched off, with the server's reason and the command that does the same from a
 * terminal.
 */
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { TextArea } from "../../kit/field.tsx";
import {
  AnswerCards,
  AnswerRefused,
  GateActions,
  LockedNote,
  NotBuiltButton,
  OffButton,
} from "../../kit/gate-card.tsx";
import {
  type CriteriaDraft,
  CriteriaEdit,
  changesIn,
  NO_CHANGES,
} from "../../kit/gate-criteria.tsx";
import { QuietMark } from "../../kit/record.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { type GateAnswer, useGateAnswer } from "./answer.ts";
import { answerCommand } from "./commands.ts";
import { gateDraft } from "./drafts.ts";
import type { OpenGateData, TaskData } from "./reads.ts";
import { GateRunUntil, toOf, useTarget, withTarget } from "./run-until.tsx";

/** Over the button of a form this session may not send; the reason itself stands under the form. */
const CANNOT_ANSWER = "This control room cannot answer this gate";

/** At the end of the line of "Your answer": that the form only reads, or whom it answers as. */
function Beside({ rights, delegate }: GateAnswer) {
  if (rights?.may === false) return <QuietMark icon="eye" text="Read only" />;
  if (delegate === undefined) return undefined;
  return <QuietMark icon="worker" text={`As ${delegate}, a delegate`} />;
}

/** The button that sends the answer; off, with why, for a session that may not. */
function AnswerButton(props: {
  readonly acting: GateAnswer;
  readonly onSend: () => void;
}) {
  const { rights, sending } = props.acting;
  if (rights?.may === true)
    return (
      // While it is sent the button shows the mark alone, so it is as wide as its word: the design's.
      <Button
        look="primary"
        loading={sending}
        loadingLabel=""
        aria-label={sending ? "Answering" : undefined}
        onClick={props.onSend}
      >
        Answer
      </Button>
    );
  // Until the server has said what the session may do, it is off and says nothing.
  return (
    <OffButton
      look="primary"
      text="Answer"
      why={rights === undefined ? "" : CANNOT_ANSWER}
    />
  );
}

/** The answers this session may give; all of them where it may give none, for the command. */
function openOf({ rights }: GateAnswer, answers: readonly string[]) {
  return rights?.may === true ? (rights.choices ?? answers) : answers;
}

/**
 * The criteria the chosen answer may change, as the server says (`GateRights.criteria`); undefined
 * for an answer that may change none, and at a gate where no answer may.
 */
function criteriaWith({ rights }: GateAnswer, chosen: string) {
  if (rights?.may !== true || rights.criteria === undefined) return undefined;
  const { list, with: carrying } = rights.criteria;
  return carrying === null || carrying.includes(chosen) ? list : undefined;
}

/** The single changes of a draft, as an answer carries them. */
function editsOf(draft: CriteriaDraft) {
  const changed = Object.entries(draft.changed)
    .filter(([id]) => !draft.removed.includes(id))
    .map(([id, text]) => ({ id, text }));
  return {
    ...(draft.removed.length > 0 && { removeCriteria: [...draft.removed] }),
    ...(changed.length > 0 && { changeCriteria: changed }),
    ...(draft.added.length > 0 && { addCriteria: [...draft.added] }),
  };
}

export function AnswerForm(props: {
  readonly gate: OpenGateData;
  readonly task: TaskData;
  /** The worker of the gate's stage, whom a note is for. */
  readonly worker: string | undefined;
}) {
  const { gate, task, worker = "the worker" } = props;
  const { answers = [], answerCommands } = gate;
  const acting = useGateAnswer(gate, task);
  const { rights, refused } = acting;
  const open = openOf(acting, answers);
  const [picked, setPicked] = useState("");
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState(NO_CHANGES);
  const chosen = open.includes(picked)
    ? picked
    : (answers.find((answer) => open.includes(answer)) ?? "");
  // One command for each answer, in their order; one alone for a gate that takes any words.
  const command =
    answerCommands[Math.max(0, answers.indexOf(chosen))] ??
    `ofs answer ${gate.id}`;
  const cannot = rights?.may === false;
  const criteria = criteriaWith(acting, chosen);
  const delegate = acting.delegate !== undefined;
  const until = useTarget(gate, task, chosen, delegate);
  const send = () =>
    acting.send({
      ...(answers.length > 0 && { choice: chosen }),
      ...(note.trim() !== "" && { text: note }),
      ...toOf(until.target),
      // Changes made under one answer do not go with another that may carry none.
      ...(criteria !== undefined && editsOf(draft)),
    });
  return (
    <>
      <AnswerCards
        label="Your answer"
        beside={<Beside {...acting} />}
        choices={answers.map((value) => ({
          value,
          label: value,
          off: !open.includes(value),
          hint: open.includes(value)
            ? undefined
            : `${acting.delegate ?? "This session"} may not give this answer.`,
        }))}
        value={chosen}
        onChange={setPicked}
      />
      <GateRunUntil
        data={until.ways}
        choice={chosen}
        chosen={until.picked}
        command={command}
        delegate={delegate}
        onChoose={until.pick}
      />
      <TextArea
        label={`Note to ${worker}`}
        rows={2}
        keep={gateDraft(task.factory.id, gate.id)}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="For example: ship it behind a flag."
        hint={cannot ? "It goes with the answer, as its text." : undefined}
      />
      {criteria !== undefined && (
        <CriteriaEdit
          label="Acceptance criteria"
          note={
            changesIn(draft) === 0
              ? `They stay as they are. A change goes with the answer ${chosen === "" ? "" : `${chosen} `}and is in force once it is taken.`
              : `${changesIn(draft)} ${changesIn(draft) === 1 ? "change goes" : "changes go"} with the answer.`
          }
          list={criteria}
          draft={draft}
          onChange={setDraft}
        />
      )}
      <GateActions>
        <NotBuiltButton
          icon={<RecordIcon name="back" />}
          text="Send back to…"
          about="send the task back to an earlier stage"
        />
        <AnswerButton acting={acting} onSend={send} />
      </GateActions>
      {refused !== undefined && (
        <AnswerRefused
          gate={gate.gate}
          reason={refused.message}
          // A form that is off has the command of the chosen answer under it already.
          command={cannot ? undefined : refused.command}
        />
      )}
      {cannot && (
        <>
          <Command
            look="quiet"
            command={answerCommand(withTarget(command, until.target), note)}
          />
          <LockedNote text={rights.reason} />
        </>
      )}
    </>
  );
}
