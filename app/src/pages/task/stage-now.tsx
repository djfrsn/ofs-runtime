/**
 * What the row of a stage says: one thing, and in its card the rest, each under a label. A stage
 * that is at work says the state of the task, in the word its card in the list has.
 */
import type { ReactNode } from "react";
import type { LineFact } from "../../kit/line-facts.tsx";
import { NowLine } from "../../kit/now.tsx";
import { useStanding, useStandingFacts } from "../../shell/standing.ts";
import type { TaskData } from "./reads.ts";

/** The words of a row, and what stands in their card. */
export interface RowSaid {
  readonly words: ReactNode;
  readonly facts: readonly LineFact[];
}

interface StageSaysProps {
  /** The task is at work in the stage: what happens now stands in place of its words. */
  readonly live: boolean;
  readonly task: TaskData;
  readonly now: string;
  readonly said: {
    readonly words: ReactNode;
    readonly facts?: readonly LineFact[] | undefined;
  };
  /** Draws the row with what it says. */
  readonly children: (said: RowSaid) => ReactNode;
}

function Live({ task, now, said, children }: StageSaysProps) {
  const { words, facts } = useStandingFacts(task, now);
  // What waits on a person is asked on the line itself.
  const asks = words.tone === "you";
  const line = asks ? words : { ...words, now: undefined, count: undefined };
  return children({
    words: <NowLine words={line} />,
    facts: [...facts, ...(said.facts ?? [])],
  });
}

export function StageSays(props: StageSaysProps) {
  if (props.live) return <Live {...props} />;
  const { words, facts = [] } = props.said;
  return props.children({ words, facts });
}

/** All that is said of the task at this moment, on the stage's own page, which has the room for it. */
export const StageNow = (props: {
  readonly task: TaskData;
  readonly now: string;
}) => <NowLine words={useStanding(props.task, props.now)} />;
