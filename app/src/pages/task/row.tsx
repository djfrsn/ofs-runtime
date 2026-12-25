/** One row of what happened to a task, drawn by its kind (`entry.ts`). */
import { ClosedGateLine } from "../../kit/gate-lines.tsx";
import { Message } from "../../kit/message.tsx";
import {
  EventLine,
  GateLine,
  StageCard,
  StageRow,
} from "../../kit/stage-list.tsx";
import { Markdown } from "../../markdown.tsx";
import { AheadLine } from "./checkpoints.tsx";
import { closedHow } from "./closed-gates.tsx";
import { CourseBody } from "./course.tsx";
import { CriteriaEntry } from "./criteria.tsx";
import type { Entry } from "./entry.ts";
import { Hold } from "./gate.tsx";
import { GuaranteesEntry } from "./guarantees.tsx";
import { NearMatchRow } from "./looks-finished.tsx";
import type { TaskData } from "./reads.ts";
import { stageLook } from "./stage-look.ts";
import { Worked, Workers } from "./stage-open.tsx";
import { SettledRow, StepIn } from "./stepped-in.tsx";
import { WaitingGate } from "./stopped.tsx";

/** An entry that is one line, or a message: all of it is in the entry. */
function Line(props: {
  readonly entry: Extract<
    Entry,
    { kind: "answered" | "message" | "closed" | "event" }
  >;
  readonly newest: boolean;
}) {
  const { entry, newest } = props;
  switch (entry.kind) {
    case "answered":
      return (
        <GateLine
          name={entry.name}
          answer={entry.answer}
          by={entry.by}
          newest={newest}
          note={
            entry.note === undefined
              ? undefined
              : {
                  text: entry.note,
                  drawn: <Markdown text={entry.note} inCard />,
                }
          }
        />
      );
    case "message":
      return (
        <Message
          text={entry.text}
          from={entry.from}
          to={entry.to}
          stand={entry.stand}
          state={entry.state}
          more={entry.more}
          newest={newest}
        >
          <Markdown text={entry.text} inCard />
        </Message>
      );
    case "closed":
      return (
        <ClosedGateLine
          name={entry.gate.gate}
          after={entry.gate.stage}
          how={closedHow(entry.gate)}
        />
      );
    case "event":
      return (
        <EventLine
          icon={entry.icon}
          text={entry.text}
          fail={entry.fail}
          from={entry.from}
        />
      );
  }
}

export function Row(props: {
  readonly entry: Entry;
  readonly task: TaskData;
  readonly now: string;
  /** Nothing happened since. */
  readonly newest: boolean;
  /** The row is of a stage that was opened: what closes that. */
  readonly onClose?: (() => void) | undefined;
}) {
  const { entry, task, now, onClose } = props;
  switch (entry.kind) {
    case "worked":
      return <Worked entry={entry} task={task} />;
    case "stage":
      return (
        <StageRow
          name={entry.name}
          words={entry.words}
          end={entry.end}
          look={stageLook(entry.name)}
          risk={entry.risk}
          onClose={onClose}
        />
      );
    case "workers":
      return <Workers entry={entry} task={task} open={onClose !== undefined} />;
    case "criteria":
      return <CriteriaEntry entry={entry} task={task} now={now} />;
    case "course":
      return (
        <CourseBody
          visit={entry.visit}
          task={task}
          now={now}
          onClose={onClose}
        />
      );
    case "guarantees":
      return <GuaranteesEntry run={entry.run} task={task} now={now} />;
    case "resolved":
      return <SettledRow task={task} resolved={entry.resolved} now={now} />;
    case "near-match":
      return <NearMatchRow step={entry.step} now={now} />;
    case "step-in":
      return <StepIn step={entry.step} now={now} />;
    case "gate":
      return (
        <StageCard>
          <WaitingGate
            key={entry.gate.id}
            gate={entry.gate}
            task={task}
            now={now}
          />
        </StageCard>
      );
    case "hold":
      return (
        <StageCard>
          <Hold hold={entry.hold} task={task} />
        </StageCard>
      );
    case "approved-ahead":
    case "passed":
      return <AheadLine entry={entry} task={task} />;
    default:
      return <Line entry={entry} newest={props.newest} />;
  }
}
