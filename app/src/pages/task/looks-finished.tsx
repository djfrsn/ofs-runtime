/**
 * "Looks finished": a commit of the target branch holds most of the work of a task that failed or
 * was cancelled, and a person says whether it is that work (docs/ui/task.md). The question stands
 * over the page of the task, with what the two do not share; on a narrow page it stands alone
 * first. An answer names the commit it was given for, so it never counts for another. The page says
 * what was compared and guesses nothing about what the difference means.
 */
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import {
  branchOf,
  type LooksFinishedData,
  looksFinishedQuery,
  percentOf,
} from "../../data/near-match.ts";
import { doerOf } from "../../data/who.ts";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { timeText } from "../../kit/format.ts";
import { ActRefused, NotBuiltButton } from "../../kit/gate-card.tsx";
import type { LineFact } from "../../kit/line-facts.tsx";
import {
  MatchAlone,
  MatchCheck,
  MatchDone,
  MatchMore,
  MatchPassed,
  MatchRow,
  MatchShare,
  type MatchSteps,
  MatchWith,
} from "../../kit/match.tsx";
import { MatchSides } from "../../kit/match-lines.tsx";
import { Badge } from "../../kit/pill.tsx";
import { FactCode, type FactRow, RecordTicket } from "../../kit/record.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { taskAddress } from "../../shell/address.ts";
import { useServices } from "../../shell/services.ts";
import { useNarrow } from "../dashboard/narrow.ts";
import {
  ActButton,
  type TaskActing,
  TaskActRefused,
  useTaskAct,
} from "./act.tsx";
import { confirmCommand, refuseCommand } from "./commands.ts";
import { plural } from "./event-parts.ts";
import {
  asksTitle,
  linesSaid,
  madeAfter,
  shareSaid,
  sidesOf,
} from "./match-words.ts";
import type { NearMatchData, NearMatchStepData, TaskData } from "./reads.ts";
import type { Source } from "./rows.ts";
import { EndPills } from "./state.tsx";
import { shortCommit } from "./stepped-in.tsx";
import { titledOf } from "../../data/title.ts";
import { ago, nameOf, sentence } from "./words.ts";
import { StageName } from "../../kit/stage-name.tsx";

type Answer = "confirm" | "refuse";

/** The commit an answer was taken for: what the page says of it once nothing waits any more. */
interface Answered {
  readonly answer: Answer;
  readonly match: NearMatchData;
}

const placeOf = ({ factory, id }: LooksFinishedData) =>
  taskAddress(factory.id, id);

/** The other tasks that look finished, the most alike first, and the way to the ones beside it. */
function useOthers(task: TaskData) {
  const { ask, addresses } = useServices();
  const { data: all = [] } = useQuery(looksFinishedQuery(ask));
  const at = all.findIndex(
    ({ id, factory }) => id === task.id && factory.id === task.factory.id,
  );
  const others = all.filter((_, place) => place !== at);
  const go = (by: number) => () => {
    const to = all.at((at + by) % all.length);
    if (to !== undefined) addresses.go(placeOf(to));
  };
  const steps: MatchSteps | undefined =
    at < 0 || others.length === 0
      ? undefined
      : { at: at + 1, of: all.length, before: go(-1), after: go(1) };
  return { steps, others };
}

/**
 * What the server said of an answer it did not take. Of one that came too late it says what is so
 * now, and no command: the command would be refused too.
 */
const Refused = ({ acting }: { readonly acting: TaskActing }) =>
  acting.refused?.gone === true ? (
    <ActRefused
      label="Your answer was not recorded"
      title="Your answer was not recorded"
      reason={`${sentence(acting.refused.message)} This is how the task is now.`}
    />
  ) : (
    <TaskActRefused acting={acting} />
  );

/** The question of this task, what was answered to it here, and how an answer is given. */
function useAnswer(task: TaskData) {
  const [answered, setAnswered] = useState<Answered>();
  // A refusal stays after the question has gone: somebody else may have answered it.
  const acting = useTaskAct(task, "here");
  const match = task.nearMatch;
  const given: TaskActing = {
    ...acting,
    give: (act, taken) =>
      acting.give(act, () => {
        if (
          match !== undefined &&
          (act.act === "confirm" || act.act === "refuse")
        )
          setAnswered({ answer: act.act, match });
        taken?.();
      }),
  };
  return { answered, acting: given, match };
}

/** No and Yes, each about the commit that is on the page. */
function Answers(props: {
  readonly task: TaskData;
  readonly match: NearMatchData;
  readonly acting: TaskActing;
  /** The words alone, where the buttons are as wide as the page. */
  readonly plain?: boolean;
}) {
  const { task, match, acting, plain = false } = props;
  const { commit } = match;
  return (
    <>
      <ActButton
        acting={acting}
        act={{ act: "refuse", commit }}
        text="No, it isn't"
        title="Say that it is not this task's work"
        command={refuseCommand(task.id, commit)}
      />
      <ActButton
        acting={acting}
        act={{ act: "confirm", commit }}
        look="primary"
        icon={plain ? undefined : <RecordIcon name="check" />}
        text="Yes, it's finished"
        title="Say that it is this task's work"
        command={confirmCommand(task.id, commit)}
      />
    </>
  );
}

const Commit = (props: {
  readonly task: TaskData;
  readonly match: NearMatchData;
  /** On a narrow page the commit has no way to it: the page of the task has. */
  readonly narrow?: boolean;
}) => {
  const { task, match, narrow = false } = props;
  const when = timeText(match.committedAt);
  return (
    <MatchWith
      where={
        <>
          On {branchOf(match)} in <code>{match.repo}</code>
        </>
      }
      code={shortCommit(match.commit)}
      title={match.title}
      about={
        madeAfter(task, match) ? `${when} · after this task stopped` : when
      }
      action={
        !narrow && (
          <NotBuiltButton
            look="ghost"
            icon={<RecordIcon name="outside" />}
            text="Open on GitHub"
            about="open the commit that holds the work"
          />
        )
      }
    />
  );
};

const Share = ({ match }: { readonly match: NearMatchData }) => (
  <MatchShare
    text={shareSaid(match)}
    said={linesSaid(match)}
    share={match.total > 0 ? match.matching / match.total : 0}
  />
);

/** What each answer does: the same as `ofs resolve --confirm` and `--refuse`. */
const Foot = (props: {
  readonly task: TaskData;
  readonly match: NearMatchData;
}) => {
  const cancelled = props.task.status === "cancelled";
  return (
    <>
      <span>
        <b>Yes</b> marks it resolved with{" "}
        <code>{shortCommit(props.match.commit)}</code>.{" "}
        {cancelled
          ? "It stays Cancelled."
          : "It stays Failed and in every failure count."}
      </span>
      <span>
        <b>No</b> leaves it {cancelled ? "cancelled" : "failed"}. You won't be
        asked about this commit again.
      </span>
    </>
  );
};

/** What waits next, once this one was answered here. */
function nextOf(others: readonly LooksFinishedData[]) {
  const [next] = others;
  if (next === undefined) return undefined;
  return {
    text: `${plural(others.length, "more task")} ${others.length === 1 ? "looks" : "look"} finished`,
    to: { kind: "inside", path: placeOf(next) },
  } as const;
}

/** Over the page: the question while it waits, else `children`, what the task's end is said in. */
function Over(props: {
  readonly task: TaskData;
  readonly children: ReactNode;
}) {
  const { task, children } = props;
  const narrow = useNarrow();
  const { answered, acting, match } = useAnswer(task);
  const { steps, others } = useOthers(task);
  const next = answered === undefined ? undefined : nextOf(others);
  // There it is asked before the task, and the task's page has the way back to it.
  if (narrow && match !== undefined) return null;
  if (match === undefined)
    return (
      <>
        {next !== undefined && (
          <MatchMore
            text={next.text}
            action={
              <ButtonLink size="row" text="Check the next one" to={next.to} />
            }
          />
        )}
        <Refused acting={acting} />
        {children}
      </>
    );
  return (
    <>
      <MatchCheck
        title={asksTitle(task)}
        mark={<Badge text="Inbox" />}
        steps={steps}
        text={`Code very like its work landed on ${branchOf(match)}${madeAfter(task, match) ? " after it stopped" : ""}. Is this task finished?`}
        actions={<Answers task={task} match={match} acting={acting} />}
        foot={<Foot task={task} match={match} />}
      >
        <Commit task={task} match={match} />
        <Share match={match} />
        <MatchSides sides={sidesOf(match)} />
      </MatchCheck>
      <Refused acting={acting} />
    </>
  );
}

/** Another task has a question of its own, and nothing of the answer to this one. */
export const LooksFinishedOver = (props: {
  readonly task: TaskData;
  readonly children: ReactNode;
}) => <Over key={props.task.id} {...props} />;

function Alone(props: {
  readonly task: TaskData;
  readonly children: ReactNode;
}) {
  const { task, children } = props;
  const [passed, setPassed] = useState(false);
  const { answered, acting, match } = useAnswer(task);
  const { steps, others } = useOthers(task);
  const open = { text: "Open the task", go: () => setPassed(true) };
  if (passed && match === undefined) return children;
  if (passed)
    return (
      <MatchPassed>
        <MatchMore
          text={asksTitle(task)}
          action={
            <Button size="row" onClick={() => setPassed(false)}>
              Check it
            </Button>
          }
        />
        {children}
      </MatchPassed>
    );
  if (match !== undefined) {
    const stopped = task.status === "cancelled" ? "was cancelled" : "failed";
    return (
      <MatchAlone
        marks={
          <>
            <EndPills task={task} />{" "}
            <RecordTicket ticket={titledOf(task).ticket} />
          </>
        }
        steps={steps}
        title={nameOf(task)}
        text={
          <>
            It {stopped}
            {task.stage !== undefined && (
              <>
                {" at "}
                <StageName plain id={task.stage} />
              </>
            )}
            {`. Code very like its work landed on ${branchOf(match)}${madeAfter(task, match) ? " after that" : ""}. Is this task finished?`}
          </>
        }
        past={open}
        foot={<Foot task={task} match={match} />}
        actions={<Answers plain task={task} match={match} acting={acting} />}
        refused={<Refused acting={acting} />}
        about={<Commit narrow task={task} match={match} />}
        share={<Share match={match} />}
      >
        <MatchSides narrow sides={sidesOf(match)} />
      </MatchAlone>
    );
  }
  if (answered === undefined)
    return acting.refused === undefined ? (
      children
    ) : (
      <MatchPassed>
        <Refused acting={acting} />
        {children}
      </MatchPassed>
    );
  const next = nextOf(others);
  const yes = answered.answer === "confirm";
  const code = <code>{shortCommit(answered.match.commit)}</code>;
  const end = task.status === "cancelled" ? "Cancelled" : "Failed";
  return (
    <MatchDone
      title={yes ? "Resolved" : "Not finished"}
      good={yes}
      more={next && `${others.length} more in your Inbox`}
      actions={
        <>
          <Button onClick={open.go}>{open.text}</Button>
          {next !== undefined && (
            <ButtonLink look="primary" text="Next" to={next.to} />
          )}
        </>
      }
    >
      {yes ? (
        <>
          {nameOf(task)} is marked finished as {code} on{" "}
          {branchOf(answered.match)}. It stays {end} in the counts.
        </>
      ) : (
        <>
          {nameOf(task)} stays {end}. You won't be asked about {code} again.
        </>
      )}
    </MatchDone>
  );
}

/** On a narrow page the question comes before the task; elsewhere it stands over it. */
export function LooksFinishedFirst(props: {
  readonly task: TaskData;
  readonly children: ReactNode;
}) {
  const narrow = useNarrow();
  return narrow ? <Alone key={props.task.id} {...props} /> : props.children;
}

/** What was found and refused before, each at its own time: not the one that waits. */
export const nearMatchRows: Source = (task) => {
  const steps = task.nearMatchSteps ?? [];
  return steps.flatMap((step, at) => {
    // The no names the commit that was found, so the two are one row.
    const refused = steps
      .slice(at)
      .some(({ kind, commit }) => kind === "refused" && commit === step.commit);
    if (step.kind === "found" && refused) return [];
    return [
      {
        at: step.at,
        entries: [
          { kind: "near-match", id: `near-match/${at}/${step.at}`, step },
        ],
      },
    ];
  });
};

export function NearMatchRow(props: {
  readonly step: NearMatchStepData;
  readonly now: string;
}) {
  const { step, now } = props;
  const found = step.kind === "found";
  const facts: LineFact[] = [
    { label: "Commit", value: <code>{shortCommit(step.commit)}</code> },
    { label: "Branch", value: branchOf(step) },
    found
      ? { label: "Match", value: `${percentOf(step)}%` }
      : {
          label: "By",
          value: doerOf({ ...step, by: step.by ?? "human" }).words,
        },
    ...(found || step.note === undefined
      ? []
      : [{ label: "Note", value: step.note }]),
    {
      label: "When",
      value: <span title={timeText(step.at)}>{ago(step.at, now)}</span>,
    },
  ];
  return (
    <MatchRow
      good={found}
      text={found ? "Looked finished" : "Not finished"}
      facts={facts}
    />
  );
}

/** The commit that waits for an answer, and how much of the work it holds. */
export function looksFinishedFacts({ nearMatch }: TaskData): FactRow[] {
  if (nearMatch === undefined) return [];
  return [
    {
      label: "Looks finished",
      value: (
        <>
          <FactCode text={shortCommit(nearMatch.commit)} /> on{" "}
          {branchOf(nearMatch)} · {percentOf(nearMatch)}%
        </>
      ),
    },
  ];
}
