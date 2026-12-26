/**
 * A task that stopped at a checkpoint, in place of the plain question of the runtime's gate there:
 * what ran, what is ahead, and its two answers. `continue` goes on, with the target its
 * button names; `iterate` runs the stage once more with a note. The form with every answer and
 * every target is one press away. Whether the session may answer is asked of the server, as at any
 * gate.
 */
import { type ReactNode, useState } from "react";
import { Button } from "../../kit/button.tsx";
import { StepsAhead, StopStats } from "../../kit/checkpoint.tsx";
import { Command } from "../../kit/command.tsx";
import { TextArea } from "../../kit/field.tsx";
import { timeText } from "../../kit/format.ts";
import { AnswerRefused, OffButton } from "../../kit/gate-card.tsx";
import { Dialog, DialogClose } from "../../kit/overlay.tsx";
import { Question, QuestionRow } from "../../kit/question.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { answererSaid } from "./answer-form.tsx";
import { type GateAnswer, useGateAnswer } from "./answer.ts";
import {
  isLastStop,
  isPlainTarget,
  NO_TARGET,
  type StopData,
  stopOf,
} from "./checkpoint-read.ts";
import { useCheckpoints } from "./checkpoints.tsx";
import { answerCommand } from "./commands.ts";
import { gateDraft } from "./drafts.ts";
import { plural } from "./event-parts.ts";
import { type GateProps, GateQuestion, LookingRow } from "./gate.tsx";
import { toOf, withTarget } from "./run-until.tsx";

interface Way {
  readonly text: string;
  /** The target it names; with `NO_TARGET` the task goes on to the next gate that opens. */
  readonly to: string;
}

/** The ways on, the main one last. Only a person says how far a task runs: a delegate names none. */
function waysOf({ targets }: StopData, delegate: boolean): readonly Way[] {
  const plain = { text: "Continue", to: NO_TARGET };
  if (delegate) return [plain];
  return [
    ...(targets.includes("next")
      ? [{ text: "Continue to next stage", to: "next" }]
      : []),
    targets.includes("pull-request")
      ? { text: "Continue to the pull request", to: "pull-request" }
      : plain,
  ];
}

/** Why this session may not give `choice`: "" until the server has said, undefined when it may. */
function offFor({ rights, delegate }: GateAnswer, choice: string) {
  if (rights === undefined) return "";
  if (!rights.may) return "This control room cannot answer this gate";
  return (rights.choices ?? [choice]).includes(choice)
    ? undefined
    : `${delegate ?? "This session"} may not give this answer`;
}

/** The question before the stage runs again: the note for its worker, which the runtime requires. */
function Iterate(props: {
  readonly stage: string;
  readonly draft: string;
  /** This answer is being sent. */
  readonly loading: boolean;
  /** Any answer is. */
  readonly busy: boolean;
  readonly onSend: (note: string) => void;
}) {
  const { stage, busy } = props;
  const [note, setNote] = useState("");
  const text = `Iterate at ${stageName(stage)}`;
  const trigger = (
    <Button
      look="ghost"
      loading={props.loading}
      loadingLabel="Sending"
      aria-disabled={busy || undefined}
    >
      <RecordIcon name="back" />
      <span title={stage}>{text}…</span>
    </Button>
  );
  if (busy) return trigger;
  return (
    <Dialog
      trigger={trigger}
      title={`Run ${stageName(stage)} again?`}
      description="The stage runs once more with your note, and the task stops here again."
      actions={
        <>
          <DialogClose>
            <Button>Not now</Button>
          </DialogClose>
          {note.trim() === "" ? (
            <OffButton look="primary" text={text} why="Write a note first" />
          ) : (
            <DialogClose>
              <Button look="primary" onClick={() => props.onSend(note)}>
                {text}
              </Button>
            </DialogClose>
          )}
        </>
      }
    >
      <TextArea
        label="Note to the worker (required)"
        rows={3}
        keep={props.draft}
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
    </Dialog>
  );
}

/** For a session that may not answer: the command of each answer. */
const Commands = (props: {
  readonly gate: string;
  readonly ways: readonly Way[];
}) => (
  <QuestionRow label="Terminal" text={<code>ofs answer</code>}>
    {props.ways.map(({ to }) => (
      <Command
        key={to}
        look="quiet"
        command={withTarget(`ofs answer ${props.gate} continue`, to)}
      />
    ))}
    <Command
      look="quiet"
      command={answerCommand(`ofs answer ${props.gate} iterate`, "…")}
    />
  </QuestionRow>
);

/** What the task did, in a sentence or two. */
const Did = (props: {
  readonly stop: StopData;
  readonly target: string | undefined;
  readonly ran: string;
  readonly known: string;
}) => {
  const { stop, target } = props;
  return (
    <>
      The task went as far as the answer at{" "}
      {isLastStop(stop.sinceGate) ? (
        "its last stop"
      ) : (
        <code>{stop.sinceGate}</code>
      )}{" "}
      said. <span title={props.known}>{props.ran}</span>
      {target !== undefined &&
        !isPlainTarget(target) &&
        target !== stop.checkpoint && (
          <>
            {" "}
            Its way did not pass <code>{target}</code>, so it stopped at the
            next checkpoint.
          </>
        )}
    </>
  );
};

function Stopped(
  props: GateProps & {
    readonly stop: StopData;
    /** Where the answer sent it, which its way may not have passed. */
    readonly target: string | undefined;
    readonly beside: ReactNode;
  },
) {
  const { stop, gate, task, now } = props;
  const acting = useGateAnswer(gate, task);
  const { rights, refused, sending } = acting;
  /** What was pressed last: that button alone shows that its answer is being sent. */
  const [pressed, setPressed] = useState<string>();
  const view = stopOf(stop, now);
  const ways = waysOf(stop, acting.delegate !== undefined);
  const noContinue = offFor(acting, "continue");
  const noIterate = offFor(acting, "iterate");
  const give = (name: string, answer: Parameters<GateAnswer["send"]>[0]) => {
    if (sending) return;
    setPressed(name);
    acting.send(answer);
  };
  return (
    <Question
      label={`Reached checkpoint: ${view.name}`}
      tone="stop"
      title={
        <>
          Reached checkpoint <code>{view.name}</code>
        </>
      }
      when={view.stopped}
      since={timeText(stop.stoppedAt)}
      steps={props.steps}
      hidden={props.hidden}
      focused={props.focused}
      refused={
        refused && (
          <AnswerRefused
            gate={view.name}
            reason={refused.message}
            // A box that is off has the commands in a row already.
            command={rights?.may === false ? undefined : refused.command}
          />
        )
      }
      said={answererSaid(acting)}
      actions={
        <>
          {props.beside}
          {noIterate === undefined ? (
            <Iterate
              stage={stop.stage}
              draft={gateDraft(task.factory.id, gate.id)}
              loading={sending && pressed === "iterate"}
              busy={sending}
              onSend={(text) => give("iterate", { choice: "iterate", text })}
            />
          ) : (
            <OffButton
              text={`Iterate at ${stageName(stop.stage)}…`}
              why={noIterate}
            />
          )}
          {ways.map(({ text, to }, at) => {
            const look = at === ways.length - 1 ? "primary" : "secondary";
            if (noContinue !== undefined)
              return (
                <OffButton key={to} look={look} text={text} why={noContinue} />
              );
            return (
              <Button
                key={to}
                look={look}
                loading={sending && pressed === to}
                loadingLabel="Sending"
                aria-disabled={sending || undefined}
                onClick={({ detail }) => {
                  if (detail < 2) give(to, { choice: "continue", ...toOf(to) });
                }}
              >
                {text}
              </Button>
            );
          })}
        </>
      }
    >
      <LookingRow gate={gate} now={now} />
      <QuestionRow
        label="Ran"
        text={view.ran}
        end={plural(stop.filesChanged, "file")}
      >
        <StopStats stats={view.stats}>
          <Did
            stop={stop}
            target={props.target}
            ran={view.ran}
            known={view.ranKnown}
          />
        </StopStats>
      </QuestionRow>
      {view.ahead.length === 0 ? (
        <QuestionRow label="Still ahead" text="No further stage is known" />
      ) : (
        <QuestionRow
          label="Still ahead"
          text={view.ahead
            .map(({ kind, name }) =>
              kind === "stage" ? stageName(name) : name,
            )
            .join(", ")}
        >
          <StepsAhead ahead={view.ahead} />
        </QuestionRow>
      )}
      {rights?.may === false && <Commands gate={gate.id} ways={ways} />}
    </Question>
  );
}

/** A gate that waits: the checkpoint the task stopped at, or else the gate as it asks. */
export function WaitingGate(props: GateProps) {
  const { gate, task } = props;
  const { stop, runTo } = useCheckpoints(task);
  const [whole, setWhole] = useState(false);
  if (whole || stop?.gateId !== gate.id)
    return <GateQuestion {...props} focused={props.focused || whole} />;
  return (
    <Stopped
      {...props}
      stop={stop}
      target={runTo?.to}
      beside={
        <Button look="link" onClick={() => setWhole(true)}>
          Every answer and target
        </Button>
      }
    />
  );
}
