/**
 * The form that answers a gate from its card in the Inbox: the gate's answers, a note, and the
 * button that sends them through the route the page of the task sends through. What the session
 * may do at the gate is asked of the server, never guessed: a session that may not answer has the
 * form switched off, with the server's reason and the command. Criteria are not changed here: an
 * answer that may carry a change leads to the form on the page of the task, which has the editor.
 * The card leaves when the server's list no longer has the gate, and by nothing here.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  ActRefused,
  type AnswerBody,
  type GateRights,
  gateRightsQuery,
  sendAnswer,
  sessionQuery,
} from "../../data/acts.ts";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { clearDraft } from "../../kit/draft.ts";
import { TextArea } from "../../kit/field.tsx";
import {
  AnswerCards,
  AnswerRefused,
  GateActions,
  GateForm,
  LockedNote,
  OffButton,
} from "../../kit/gate-card.tsx";
import { QuietMark } from "../../kit/record.tsx";
import { useToast } from "../../kit/toast.tsx";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { answerCommand, START_COMMAND } from "../task/commands.ts";
import { gateDraft } from "../task/drafts.ts";
import type { OpenGateData } from "./reads.ts";

/** Over the button of a form this session may not send; the reason itself stands under the form. */
const CANNOT_ANSWER = "This control room cannot answer this gate";

interface RowAnswer {
  /** Undefined until the server has said what the session may do here. */
  readonly rights: GateRights | undefined;
  /** The delegate the page answers as; undefined for a person, and for a session that cannot act. */
  readonly delegate: string | undefined;
  /** True from the click until the list, read again, has no such gate. */
  readonly sending: boolean;
  /** What the server said of the last answer, when it did not take it. */
  readonly refused: ActRefused | undefined;
  readonly send: (answer: Omit<AnswerBody, "gate">) => void;
}

function useRowAnswer(
  gate: OpenGateData,
  onAnswered: (gate: string) => void,
): RowAnswer {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const rights = useQuery(
    gateRightsQuery(ask, gate.factory.id, gate.taskId, gate.id),
  );
  const session = useQuery(sessionQuery(ask));
  /** The lists that have the gate: this page's, the frame's count and the task's own page. */
  const readAgain = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["inbox"] }),
      client.invalidateQueries({ queryKey: ["overview"] }),
      client.invalidateQueries({ queryKey: ["task", gate.taskId] }),
    ]);
  const answer = useMutation({
    mutationFn: (body: AnswerBody) => sendAnswer({ ask, send, client }, body),
    onSuccess: ({ runnerAlive }) => {
      clearDraft(gateDraft(gate.factory.id, gate.id));
      onAnswered(gate.id);
      if (!runnerAlive)
        toast({
          state: "warn",
          word: "Answered",
          title: "No runner is alive",
          description: `The task goes on when one starts: ${START_COMMAND}.`,
          id: `answered-${gate.id}`,
        });
      // The stream says so too; where it is down, this is what takes the card away.
      return readAgain();
    },
    onError: (refused) => {
      if (!(refused instanceof ActRefused && refused.gone))
        return client.invalidateQueries({ queryKey: ["gate-rights", gate.id] });
      // Somebody else answered, or the task ended: the card goes with the next read, so the
      // reason is said where it stays.
      onAnswered(gate.id);
      toast({
        state: "fail",
        word: "Not recorded",
        title: "The answer was not recorded",
        description: refused.message,
        id: `refused-${gate.id}`,
      });
      return readAgain();
    },
  });
  const acts = session.data?.acts;
  return {
    rights: rights.data,
    delegate: acts?.kind === "delegate" ? acts.name : undefined,
    sending: answer.isPending || answer.isSuccess,
    refused:
      answer.error === null
        ? undefined
        : answer.error instanceof ActRefused
          ? answer.error
          : new ActRefused("The answer could not be sent."),
    send: (body) => answer.mutate({ ...body, gate: gate.id }),
  };
}

/** At the end of the line of "Your answer": that the form only reads, or whom it answers as. */
function Beside({ rights, delegate }: RowAnswer) {
  if (rights?.may === false) return <QuietMark icon="eye" text="Read only" />;
  if (delegate === undefined) return undefined;
  return <QuietMark icon="worker" text={`As ${delegate}, a delegate`} />;
}

/** The button that sends the answer; off, with why, for a session that may not. */
function AnswerButton(props: {
  readonly acting: RowAnswer;
  readonly onSend: () => void;
}) {
  const { rights, sending } = props.acting;
  if (rights?.may === true)
    return (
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

/** Whether the server lets the chosen answer change the task's criteria. */
function carriesCriteria({ rights }: RowAnswer, chosen: string): boolean {
  if (rights?.may !== true || rights.criteria === undefined) return false;
  const carrying = rights.criteria.with;
  return carrying === null || carrying.includes(chosen);
}

/** Under the note: what a form that is off does with it, or what an answer from here leaves alone. */
function noteHint(acting: RowAnswer, chosen: string): string | undefined {
  if (acting.rights?.may === false)
    return "It goes with the answer, as its text.";
  if (!carriesCriteria(acting, chosen)) return undefined;
  return `The answer ${chosen === "" ? "" : `${chosen} `}may change the task's acceptance criteria. Sent from here it leaves them as they are.`;
}

/** What the server said of an answer it did not take, and for a form that is off the command. */
function Said(props: {
  readonly gate: OpenGateData;
  readonly acting: RowAnswer;
  /** `ofs answer` for what is chosen and written. */
  readonly command: string;
}) {
  const { gate, command } = props;
  const { rights, refused } = props.acting;
  const cannot = rights?.may === false;
  return (
    <>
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
          <Command look="quiet" command={command} />
          <LockedNote text={rights.reason} />
        </>
      )}
    </>
  );
}

export function RowAnswerForm(props: {
  readonly gate: OpenGateData;
  /** Told once the server took an answer, or said the gate takes none any more. */
  readonly onAnswered: (gate: string) => void;
}) {
  const { gate } = props;
  const { answers = [], answerCommands = [] } = gate;
  const acting = useRowAnswer(gate, props.onAnswered);
  const { rights } = acting;
  // The answers this session may give; all of them where it may give none, for the command.
  const open = rights?.may === true ? (rights.choices ?? answers) : answers;
  const [picked, setPicked] = useState("");
  const [note, setNote] = useState("");
  const chosen = open.includes(picked)
    ? picked
    : (answers.find((answer) => open.includes(answer)) ?? "");
  // One command for each answer, in their order; one alone for a gate that takes any words.
  const command =
    answerCommands[Math.max(0, answers.indexOf(chosen))] ??
    `ofs answer ${gate.id}`;
  const send = () =>
    acting.send({
      ...(answers.length > 0 && { choice: chosen }),
      ...(note.trim() !== "" && { text: note }),
    });
  return (
    <GateForm>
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
      <TextArea
        label="Note"
        rows={2}
        keep={gateDraft(gate.factory.id, gate.id)}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder="For example: ship it behind a flag."
        hint={noteHint(acting, chosen)}
      />
      <GateActions>
        {carriesCriteria(acting, chosen) && (
          <ButtonLink
            to={{
              kind: "inside",
              path: taskAddress(gate.factory.id, gate.taskId),
            }}
            text="Change the criteria on the task's page"
          />
        )}
        <AnswerButton acting={acting} onSend={send} />
      </GateActions>
      <Said
        gate={gate}
        acting={acting}
        command={answerCommand(command, note)}
      />
    </GateForm>
  );
}
