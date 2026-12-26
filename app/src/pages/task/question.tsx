/**
 * What a task waits for a person to say, in the place of the message box: each gate that waits,
 * one at a time and the oldest first, or that the task failed. While there is one, no message can
 * be written; what was written before is there again after the answer.
 */
import { useState } from "react";
import type { CourseData } from "./depth-reads.ts";
import type { EvidenceData } from "./evidence-reads.ts";
import { FailedQuestion } from "./failed.tsx";
import type { BlueprintData, TaskData } from "./reads.ts";
import { WaitingGate } from "./stopped.tsx";

/**
 * It failed, and nobody has said what becomes of it. One that looks finished asks that over the
 * page (`looks-finished.tsx`), and one thing is asked at a time.
 */
const isFailed = (task: TaskData) =>
  task.status === "failed" &&
  task.resolved === undefined &&
  task.finishedByHand === undefined &&
  task.nearMatch === undefined;

/** The gates that wait. A task that ended asks nothing at them any more. */
const gatesOf = ({ openGates, finishedAt }: TaskData) =>
  finishedAt === undefined
    ? openGates.toSorted(
        (a, b) => Date.parse(a.openedAt) - Date.parse(b.openedAt),
      )
    : [];

export const isAsking = (task: TaskData) =>
  isFailed(task) || gatesOf(task).length > 0;

export function Questions(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly course: CourseData;
  readonly evidence: EvidenceData | null;
  readonly now: string;
}) {
  const { blueprint, ...rest } = props;
  const gates = gatesOf(props.task);
  const [chosen, choose] = useState<string>();
  if (gates.length === 0)
    return (
      <FailedQuestion task={props.task} blueprint={blueprint} now={props.now} />
    );
  // One that was answered is gone, and the oldest of the others stands there.
  const at = Math.max(
    0,
    gates.findIndex(({ id }) => id === chosen),
  );
  const go = (by: number) => () =>
    choose(gates.at((at + by) % gates.length)?.id);
  // All of them are there, so that what was written or picked in one is kept.
  return gates.map((gate, place) => (
    <WaitingGate
      key={gate.id}
      {...rest}
      gate={gate}
      hidden={place !== at}
      focused={gate.id === chosen}
      steps={
        gates.length === 1
          ? undefined
          : { at: at + 1, of: gates.length, before: go(-1), after: go(1) }
      }
    />
  ));
}
