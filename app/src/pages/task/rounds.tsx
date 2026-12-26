/**
 * What the page says of a task that was opened again: the round it is in, after its state; the rounds
 * before in one row that opens; and why the last one began. Only for a task with states: a round is
 * told by how far it came in them.
 */
import { shownStates, statesOf } from "../../data/task-states.ts";
import { firstWords } from "../../kit/first-words.ts";
import { FoldEnd, LineFold } from "../../kit/line-fold.tsx";
import { Link } from "../../kit/link.tsx";
import { Badge } from "../../kit/pill.tsx";
import { stageName } from "../../kit/stage-words.ts";
import {
  RoundCards,
  StateLine,
  StateLines,
  WhyRow,
} from "../../kit/states.tsx";
import type { RoundData, TaskData } from "./reads.ts";
import { agoWords } from "./state-time.ts";

/** The rounds of a task with states that was opened again; none for any other. */
const roundsOf = (task: TaskData): readonly RoundData[] =>
  statesOf(task) === undefined || (task.rounds?.length ?? 0) < 2
    ? []
    : (task.rounds ?? []);

export function RoundPill({ task }: { readonly task: TaskData }) {
  const now = roundsOf(task).at(-1);
  return now && <Badge text={`Round ${now.round}`} />;
}

const ENDS = {
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
} satisfies Record<NonNullable<RoundData["end"]>, string>;

/** In the middle of a line a word begins small; one that is no plain word ("QA") stays as it is. */
const inLine = (name: string) =>
  /^\p{Lu}\p{Ll}/u.test(name)
    ? name.charAt(0).toLowerCase() + name.slice(1)
    : name;

/** `Tested, merged`: the states a round reached, or how it ended when it reached none. */
function cameTo(round: RoundData): string {
  const reached = (statesOf(round)?.states ?? [])
    .filter((state) => state.reached)
    .map(({ name }, at) => (at === 0 ? name : inLine(name)));
  if (reached.length > 0) return reached.join(", ");
  return round.end === undefined ? "Not recorded" : ENDS[round.end];
}

/** How far one round came, and what failed in it. `named` where there are several. */
function Came(props: { readonly round: RoundData; readonly named: boolean }) {
  const { round, named } = props;
  const states = statesOf(round);
  const failed = (states?.states ?? [])
    .flatMap(({ parts }) => parts)
    .filter(({ is }) => is === "failed");
  return (
    <StateLines
      {...(named && { title: `Round ${round.round}`, end: cameTo(round) })}
      states={
        states === undefined
          ? []
          : shownStates(states, { status: round.end ?? "completed" })
      }
    >
      {failed.map(({ name, reason }) => (
        <StateLine
          key={name}
          part
          stand="fail"
          name={stageName(name)}
          end={reason && firstWords(reason)}
        />
      ))}
    </StateLines>
  );
}

/** The check that failed, with where to read of it, or else what the person wrote. */
function Why({ round }: { readonly round: RoundData }) {
  const { check, reason = "" } = round;
  if (check === undefined) return firstWords(reason);
  const text = `${stageName(check.name)} failed`;
  return check.url === undefined ? (
    text
  ) : (
    <Link small text={text} to={{ kind: "outside", url: check.url }} />
  );
}

export function Rounds(props: {
  readonly task: TaskData;
  readonly now: string;
}) {
  const rounds = roundsOf(props.task);
  const before = rounds.slice(0, -1);
  const [first] = before;
  const last = before.at(-1);
  const now = rounds.at(-1);
  if (first === undefined || last === undefined || now === undefined)
    return null;
  const several = before.length > 1;
  return (
    <RoundCards>
      <LineFold
        look="card"
        title={
          several
            ? `Rounds ${first.round}–${last.round}`
            : `Round ${first.round}`
        }
        says={<FoldEnd>{cameTo(last)}</FoldEnd>}
      >
        {before.map((round) => (
          <Came key={round.round} round={round} named={several} />
        ))}
      </LineFold>
      <WhyRow
        icon="again"
        title="Reopened"
        end={agoWords(Date.parse(props.now) - Date.parse(now.startedAt))}
      >
        <Why round={now} />
      </WhyRow>
    </RoundCards>
  );
}
