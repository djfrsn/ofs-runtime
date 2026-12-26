/**
 * The answers of a gate: a button for each, the note that goes with it, and the rows of what else
 * it carries, which are how far it sends the task and the changes of the criteria. A session that
 * may not answer has the buttons off, the server's reason, and the commands that do the same from
 * a terminal.
 */
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { AnswerRefused, OffButton } from "../../kit/gate-card.tsx";
import {
  type CriteriaDraft,
  CriteriaEdit,
  changesIn,
  NO_CHANGES,
} from "../../kit/gate-criteria.tsx";
import { QuestionNote, QuestionRow } from "../../kit/question.tsx";
import { QuietMark } from "../../kit/record.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { type GateAnswer, useGateAnswer } from "./answer.ts";
import { answerCommand } from "./commands.ts";
import { gateDraft } from "./drafts.ts";
import { plural } from "./event-parts.ts";
import type { EvidenceData } from "./evidence-reads.ts";
import { judgedOf } from "./gate-facts.tsx";
import type { OpenGateData, TaskData } from "./reads.ts";
import { RunUntilRows, toOf, useTargets, withTarget } from "./run-until.tsx";

/** Over a button this session may not press; the reason itself stands over the buttons. */
const CANNOT_ANSWER = "This control room cannot answer this gate";

/** At a gate that takes any words: there is one button, and it names no answer. */
const ANY = "";

/** The answers this session may give; all of them where it may give none, for the commands. */
function openOf({ rights }: GateAnswer, answers: readonly string[]) {
  return rights?.may === true ? (rights.choices ?? answers) : answers;
}

/**
 * The criteria an answer may change, as the server says (`GateRights.criteria`), and the answers
 * that may; undefined at a gate where none may.
 */
function editableOf({ rights }: GateAnswer, open: readonly string[]) {
  if (rights?.may !== true || rights.criteria === undefined) return undefined;
  const { list, with: carrying } = rights.criteria;
  const by = open.filter((one) => carrying === null || carrying.includes(one));
  return by.length === 0 ? undefined : { list, by };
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

/** What a person has put into the answer of a gate, and the giving of it. */
export function useAnswerForm(gate: OpenGateData, task: TaskData) {
  const answers = gate.answers?.length ? gate.answers : [ANY];
  const acting = useGateAnswer(gate, task);
  const [note, setNote] = useState("");
  const [draft, setDraft] = useState(NO_CHANGES);
  /** What was pressed last: that button alone shows that its answer is being sent. */
  const [pressed, setPressed] = useState<string>();
  const open = openOf(acting, answers);
  const delegate = acting.delegate !== undefined;
  const until = useTargets(gate, task, open, delegate);
  const editable = editableOf(acting, open);
  return {
    gate,
    task,
    acting,
    answers,
    open,
    note,
    setNote,
    draft,
    setDraft,
    until,
    editable,
    pressed: acting.sending ? pressed : undefined,
    /** One command for each answer, in their order; one alone for a gate that takes any words. */
    commandOf: (answer: string) =>
      gate.answerCommands[answers.indexOf(answer)] ?? `ofs answer ${gate.id}`,
    give: (answer: string) => {
      if (acting.sending) return;
      setPressed(answer);
      acting.send({
        ...(answer !== ANY && { choice: answer }),
        ...(note.trim() !== "" && { text: note }),
        ...toOf(until.targetOf(answer)),
        // Changes of the criteria do not go with an answer that may carry none.
        ...(editable?.by.includes(answer) && editsOf(draft)),
      });
    },
  };
}

type AnswerFormData = ReturnType<typeof useAnswerForm>;

/** The rows of what an answer carries, and for a session that may not give one, its commands. */
export function AnswerRows(props: {
  readonly form: AnswerFormData;
  readonly evidence: EvidenceData | null;
}) {
  const { form } = props;
  const judged = judgedOf(props.evidence);
  const { acting, editable, draft, until, commandOf } = form;
  const changes = changesIn(draft);
  return (
    <>
      {editable !== undefined && (
        <QuestionRow
          label="Criteria"
          text={
            changes === 0
              ? (judged?.text ?? String(editable.list.length))
              : plural(changes, "change")
          }
          end={
            editable.by.includes(ANY)
              ? undefined
              : `with ${editable.by.map(stageName).join(", ")}`
          }
        >
          <CriteriaEdit
            label="Acceptance criteria"
            note={changes === 0 ? "" : `${plural(changes, "change")} so far.`}
            list={editable.list}
            unmet={judged?.unmet}
            draft={draft}
            onChange={form.setDraft}
          />
        </QuestionRow>
      )}
      <RunUntilRows
        until={until}
        commandOf={commandOf}
        delegate={acting.delegate !== undefined}
      />
      {acting.rights?.may === false && (
        <QuestionRow label="Terminal" text={<code>ofs answer</code>}>
          {form.answers.map((answer) => (
            <Command
              key={answer}
              look="quiet"
              command={answerCommand(
                withTarget(commandOf(answer), until.targetOf(answer)),
                form.note,
              )}
            />
          ))}
        </QuestionRow>
      )}
    </>
  );
}

/** Why the session may not answer, or whom it answers as. */
export function answererSaid({ rights, delegate }: GateAnswer) {
  if (rights?.may === false)
    return (
      <>
        <QuietMark icon="eye" text="Read only" /> {rights.reason}
      </>
    );
  if (delegate === undefined) return undefined;
  return <QuietMark icon="worker" text={`As ${delegate}, a delegate`} />;
}

export function AnswerNote(props: {
  readonly form: AnswerFormData;
  /** The worker of the gate's stage, whom a note is for. */
  readonly worker: string;
}) {
  const { form, worker } = props;
  return (
    <QuestionNote
      label={`Note to ${worker}`}
      placeholder={form.answers.includes(ANY) ? "Your decision" : "Note"}
      keep={gateDraft(form.task.factory.id, form.gate.id)}
      value={form.note}
      onText={form.setNote}
    />
  );
}

/** Why this session may not give an answer: "" until the server has said, undefined when it may. */
function offFor({ acting, open }: AnswerFormData, answer: string) {
  const { rights, delegate } = acting;
  if (rights === undefined) return "";
  if (!rights.may) return CANNOT_ANSWER;
  return open.includes(answer)
    ? undefined
    : `${delegate ?? "This session"} may not give this answer`;
}

function AnswerButton(props: {
  readonly form: AnswerFormData;
  readonly answer: string;
  readonly look: "primary" | "secondary";
}) {
  const { form, answer, look } = props;
  const text = answer === ANY ? "Answer" : stageName(answer);
  const off = offFor(form, answer);
  if (off !== undefined) return <OffButton look={look} text={text} why={off} />;
  const { sending } = form.acting;
  return (
    <Button
      look={look}
      title={answer === ANY ? undefined : answer}
      loading={form.pressed === answer}
      loadingLabel="Sending"
      aria-disabled={sending || undefined}
      // The second click of a double click is no second answer: the next gate may stand here then.
      onClick={({ detail }) => {
        if (detail < 2) form.give(answer);
      }}
    >
      {text}
    </Button>
  );
}

/** A button for each answer. The first is the one a gate is there for: it is the main one, and last. */
export function AnswerButtons({ form }: { readonly form: AnswerFormData }) {
  const [first = ANY, ...others] = form.answers;
  return (
    <>
      {others.map((answer) => (
        <AnswerButton
          key={answer}
          form={form}
          answer={answer}
          look="secondary"
        />
      ))}
      <AnswerButton form={form} answer={first} look="primary" />
    </>
  );
}

/** What the server said of an answer it did not take. */
export function refusedOf({ acting, gate }: AnswerFormData) {
  const { refused, rights } = acting;
  return refused === undefined ? undefined : (
    <AnswerRefused
      gate={gate.gate}
      reason={refused.message}
      // A form that is off has the commands in a row already.
      command={rights?.may === false ? undefined : refused.command}
    />
  );
}
