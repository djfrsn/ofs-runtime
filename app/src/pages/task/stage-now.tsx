/** What happens in the stage a task is at, in the words its card in the list has. */
import type { ReactNode } from "react";
import { NowLine } from "../../kit/now.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { useStanding } from "../../shell/standing.ts";
import type { TaskData } from "./reads.ts";

export function StageNow(props: {
  readonly task: TaskData;
  readonly now: string;
  /** Said before them: that the stage was at work before. */
  readonly before: string;
}) {
  const { task, now, before } = props;
  const words = useStanding(task, now);
  // Its row begins with the stage's name.
  const named = task.stage !== undefined && words.now === stageName(task.stage);
  return (
    <NowLine
      before={before}
      words={named ? { ...words, now: undefined } : words}
    />
  );
}

/** What the row of a stage says: the state of the task while the stage is at work, else its words. */
export function StageSays(props: {
  readonly live: { readonly before: string } | undefined;
  readonly task: TaskData;
  readonly now: string;
  readonly children: ReactNode;
}) {
  const { live, task, now, children } = props;
  return live === undefined ? (
    children
  ) : (
    <StageNow task={task} now={now} before={live.before} />
  );
}
