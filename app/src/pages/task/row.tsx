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
import { VisitClock } from "./elapsed-stage.tsx";
import type { Entry } from "./entry.ts";
import { Hold } from "./gate.tsx";
import { GuaranteesEntry } from "./guarantees.tsx";
import { NearMatchRow } from "./looks-finished.tsx";
import { LineFacts } from "../../kit/line-facts.tsx";
import { OpenedAnswer } from "./opened.tsx";
import { PausedCard } from "./pause.tsx";
import type { TaskData } from "./reads.ts";
import { stageLook } from "./stage-look.ts";
import { StageSays } from "./stage-now.tsx";
import { pageOfVisit, Worked, Workers } from "./stage-open.tsx";
import { SettledRow, StepIn } from "./stepped-in.tsx";

/** An entry that is one line, or a message: all of it is in the entry. */
function Line(props: {
  readonly entry: Extract<
    Entry,
    { kind: "answered" | "message" | "closed" | "event" }
  >;
  readonly task: TaskData;
  readonly newest: boolean;
}) {
  const { entry, task, newest } = props;
  switch (entry.kind) {
    case "answered":
      return (
        <GateLine
          name={entry.name}
          answer={entry.answer}
          facts={entry.facts}
          newest={newest}
          note={entry.note}
        >
          {/* A finger that opens the row sees no card; who answered is under the answer. */}
          <LineFacts
            facts={entry.facts.filter(({ label }) => label !== "By")}
          />
          <OpenedAnswer task={task} gate={entry.gate} />
        </GateLine>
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

/** The row of a stage, with the time that goes on after its words. */
function StageEntry(props: {
  readonly entry: Extract<Entry, { kind: "stage" }>;
  readonly task: TaskData;
  readonly now: string;
  readonly fold: StageFold | undefined;
}) {
  const { entry, task, now, fold } = props;
  return (
    <StageSays
      live={entry.live === true}
      task={task}
      now={now}
      said={{
        words:
          entry.counts === true && entry.n !== undefined ? (
            <>
              {entry.words} · <VisitClock task={task} n={entry.n} />
            </>
          ) : (
            ((fold?.open === true ? entry.brief : undefined) ?? entry.words)
          ),
        facts: entry.facts,
      }}
    >
      {(said) => (
        <StageRow
          name={entry.name}
          visit={entry.visit}
          {...said}
          end={entry.end}
          look={stageLook(entry.name, entry.reviewed)}
          risk={entry.risk}
          to={pageOfVisit(task, entry.n)}
          fold={fold}
        />
      )}
    </StageSays>
  );
}

/** What holds the task; a pause says who gave it. */
function HoldEntry(props: {
  readonly entry: Extract<Entry, { kind: "hold" }>;
  readonly task: TaskData;
  readonly now: string;
}) {
  const { hold } = props.entry;
  const { pause } = hold;
  return (
    <StageCard>
      {pause === undefined ? (
        <Hold hold={hold} />
      ) : (
        <PausedCard
          hold={hold}
          pause={pause}
          task={props.task}
          now={props.now}
        />
      )}
    </StageCard>
  );
}

export function Row(props: {
  readonly entry: Entry;
  readonly task: TaskData;
  readonly now: string;
  /** Nothing happened since. */
  readonly newest: boolean;
  /** Whether the stage it is of is open, and what a press on the stage's row does about it. */
  readonly fold?: StageFold | undefined;
}) {
  const { entry, task, now, newest, fold } = props;
  const open = newest || fold?.open === true;
  // What a row begins with it has again when that changes: open as the newest, closed after that.
  const key = String(open);
  switch (entry.kind) {
    case "worked":
      return <Worked entry={entry} task={task} />;
    case "stage":
      return <StageEntry entry={entry} task={task} now={now} fold={fold} />;
    case "workers":
      return <Workers entry={entry} task={task} open={open} now={now} />;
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
        <CourseBody visit={entry.visit} task={task} now={now} fold={fold} />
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
      return <HoldEntry entry={entry} task={task} now={now} />;
    case "approved-ahead":
    case "passed":
      return <AheadLine entry={entry} task={task} />;
    default:
      return <Line entry={entry} task={task} newest={newest} />;
  }
}
