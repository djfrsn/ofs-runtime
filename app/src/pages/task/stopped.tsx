/**
 * The card of a task that stopped at a checkpoint, in place of the plain card of the runtime's gate
 * there: what ran, what is ahead, and its two answers. `continue` goes on, with the target its
 * button names; `iterate` runs the stage once more with a note. The form with every answer and
 * every target is one press away. Whether the session may answer is asked of the server, as at any
 * gate.
 */
import { type ReactNode, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "../../kit/button.tsx";
import { CheckpointCard } from "../../kit/checkpoint.tsx";
import { Command } from "../../kit/command.tsx";
import { TextArea } from "../../kit/field.tsx";
import { timeText } from "../../kit/format.ts";
import { AnswerRefused, LockedNote, OffButton } from "../../kit/gate-card.tsx";
import { Dialog, DialogClose } from "../../kit/overlay.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { stageName } from "../../kit/stage-words.ts";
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
import { GateNote, OpenGate } from "./gate.tsx";
import { goTo, questionId } from "./question.ts";
import type { OpenGateData, TaskData } from "./reads.ts";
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

/** Under the buttons of a session that may not answer: the command of each, and the reason. */
const Commands = (props: {
  readonly gate: string;
  readonly ways: readonly Way[];
  readonly reason: string;
}) => (
  <>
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
    <LockedNote text={props.reason} />
  </>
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

function Stopped(props: {
  readonly stop: StopData;
  /** Where the answer sent it, which its way may not have passed. */
  readonly target: string | undefined;
  readonly gate: OpenGateData;
  readonly task: TaskData;
  readonly now: string;
  readonly beside: ReactNode;
}) {
  const { stop, gate, task } = props;
  const acting = useGateAnswer(gate, task);
  const { rights, refused, sending } = acting;
  /** What was pressed last: that button alone shows that its answer is being sent. */
  const [pressed, setPressed] = useState<string>();
  const view = stopOf(stop, props.now);
  const ways = waysOf(stop, acting.delegate !== undefined);
  const noContinue = offFor(acting, "continue");
  const noIterate = offFor(acting, "iterate");
  const give = (name: string, answer: Parameters<GateAnswer["send"]>[0]) => {
    if (sending) return;
    setPressed(name);
    acting.send(answer);
  };
  return (
    <CheckpointCard
      id={questionId(gate)}
      name={view.name}
      stopped={view.stopped}
      since={timeText(stop.stoppedAt)}
      note={<GateNote gate={gate} now={props.now} />}
      stats={view.stats}
      ahead={view.ahead}
      beside={props.beside}
      actions={
        <>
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
                onClick={() => give(to, { choice: "continue", ...toOf(to) })}
              >
                {text}
              </Button>
            );
          })}
        </>
      }
      under={
        <>
          {refused !== undefined && (
            <AnswerRefused
              gate={view.name}
              reason={refused.message}
              // A card that is off has the commands under it already.
              command={rights?.may === false ? undefined : refused.command}
            />
          )}
          {rights?.may === false && (
            <Commands gate={gate.id} ways={ways} reason={rights.reason} />
          )}
        </>
      }
    >
      <Did
        stop={stop}
        target={props.target}
        ran={view.ran}
        known={view.ranKnown}
      />
    </CheckpointCard>
  );
}

/** A gate that waits: the card of the checkpoint the task stopped at, or else the gate's own. */
export function WaitingGate(props: {
  readonly gate: OpenGateData;
  readonly task: TaskData;
  readonly now: string;
}) {
  const { gate, task, now } = props;
  const { stop, runTo } = useCheckpoints(task);
  const [whole, setWhole] = useState(false);
  if (whole || stop?.gateId !== gate.id)
    return <OpenGate gate={gate} task={task} now={now} />;
  return (
    <Stopped
      stop={stop}
      target={runTo?.to}
      gate={gate}
      task={task}
      now={now}
      beside={
        <Button
          look="link"
          onClick={() => {
            // Drawn at once, so that the focus has the form to go to.
            flushSync(() => setWhole(true));
            goTo(gate);
          }}
        >
          Every answer and target
        </Button>
      }
    />
  );
}
