/** Where the time of one visit went, in the timeline: under its row and on the lines of its attempts. */
import { StageTime } from "../../kit/elapsed.tsx";
import { spentText } from "../../kit/format.ts";
import type { AttemptSpent } from "../../kit/attempt-line.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { longestFirst, type VisitSpent } from "./elapsed.ts";
import { useSpent } from "./elapsed-view.ts";
import type { TaskData } from "./reads.ts";

const useVisitSpent = (task: TaskData, n: number): VisitSpent | undefined =>
  useSpent(task)?.visits.find((visit) => visit.n === n);

/** The time of a visit that goes on. */
export function VisitClock(props: {
  readonly task: TaskData;
  readonly n: number;
}) {
  return spentText(useVisitSpent(props.task, props.n)?.seconds ?? 0);
}

/** The divided bar of an opened visit and its kinds; none for one kind, which is all of its time. */
export function TimeOfStage(props: {
  readonly task: TaskData;
  readonly n: number;
}) {
  const spent = useVisitSpent(props.task, props.n);
  if (spent === undefined || spent.parts.length < 2) return null;
  return (
    <StageTime
      label={`Time of ${stageName(spent.stage ?? "")}`}
      parts={spent.parts}
      longest={longestFirst(spent.parts)}
    />
  );
}

interface AttemptTimes {
  readonly took?: string;
  readonly spent?: AttemptSpent;
}

/** What the line of an attempt says of its time; nothing where the server does not say it. */
export function useAttemptsSpent(task: TaskData, n: number) {
  const attempts = useVisitSpent(task, n)?.attempts ?? [];
  const most = Math.max(1, ...attempts.map(({ seconds }) => seconds));
  return (attempt: number): AttemptTimes => {
    const own = attempts.find((one) => one.attempt === attempt);
    if (own === undefined) return {};
    const { parts, seconds } = own;
    return {
      took: spentText(seconds),
      spent: {
        parts,
        longest: longestFirst(parts),
        share: (100 * seconds) / most,
      },
    };
  };
}
