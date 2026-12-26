/** One row of what happened to a task, drawn by its kind (`entry.ts`). */
import { ClosedGateLine } from "../../kit/gate-lines.tsx";
import { Message } from "../../kit/message.tsx";
import {
  EventLine,
  GateLine,
  StageCard,
  type StageFold,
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
import { StageSays } from "./stage-now.tsx";
import { threadOf, Worked, Workers } from "./stage-open.tsx";
import { SettledRow, StepIn } from "./stepped-in.tsx";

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
          // The end of the task always comes after it: closed, it would never say why nobody got it.
          newest={newest || entry.stand === "missed"}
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
  /** Whether the stage it is of is open, and what a press on the stage's row does. */
  readonly fold?: StageFold | undefined;
}) {
  const { entry, task, now, newest, onClose, fold } = props;
  const open = newest || onClose !== undefined;
  // What a row begins with it has again when that changes: open as the newest, closed after that.
  const key = String(open);
  switch (entry.kind) {
    case "worked":
      return <Worked entry={entry} task={task} />;
    case "stage":
      return (
        <StageRow
          name={entry.name}
          words={
            <StageSays live={entry.live} task={task} now={now}>
              {entry.words}
            </StageSays>
          }
          end={entry.end}
          look={stageLook(entry.name)}
          risk={entry.risk}
          to={threadOf(task, entry.n)}
          fold={fold}
        />
      );
    case "workers":
      return <Workers key={key} entry={entry} task={task} open={open} />;
    case "criteria":
      return (
        <CriteriaEntry
          key={key}
          entry={entry}
          task={task}
          now={now}
          open={open}
        />
      );
    case "course":
      return (
        <CourseBody
          key={key}
          open={open}
          visit={entry.visit}
          task={task}
          now={now}
          onClose={onClose}
        />
      );
    case "guarantees":
      return (
        <GuaranteesEntry
          key={key}
          run={entry.run}
          task={task}
          now={now}
          open={open}
        />
      );
    case "resolved":
      return (
        <SettledRow
          key={key}
          task={task}
          resolved={entry.resolved}
          now={now}
          open={open}
        />
      );
    case "near-match":
      return <NearMatchRow step={entry.step} now={now} />;
    case "step-in":
      return <StepIn key={key} step={entry.step} now={now} open={open} />;
    case "hold":
      return (
        <StageCard>
          <Hold hold={entry.hold} />
        </StageCard>
      );
    case "approved-ahead":
    case "passed":
      return <AheadLine entry={entry} task={task} />;
    default:
      return <Line entry={entry} newest={newest} />;
  }
}
