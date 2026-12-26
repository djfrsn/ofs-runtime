/** Which rows of the list are open. */
import { useState } from "react";
import { currentOf, tallyOf } from "./model.ts";
import type { PlanData } from "./reads.ts";

export const planKey = ({ file }: PlanData) => `plan ${file}`;
export const groupKey = ({ file }: PlanData, group: string) =>
  `group ${file} ${group}`;

/** The current plan, and each group in which a task runs or waits on a person. */
const openAtFirst = (plans: readonly PlanData[]): string[] => {
  const current = currentOf(plans);
  return [
    ...(current === undefined ? [] : [planKey(current)]),
    ...plans.flatMap((plan) =>
      plan.groups
        .filter(({ count, tasks }) => {
          const { running, person } = tallyOf(count, tasks);
          return running + person > 0;
        })
        .map(({ group }) => groupKey(plan, group)),
    ),
  ];
};

export interface Folds {
  readonly isOpen: (key: string) => boolean;
  readonly turn: (key: string) => void;
}

/**
 * What a person opened or closed stays so. What was opened for them stays open too when the task it
 * was opened for finishes: a change of the plan closes no row under the reader.
 */
export function useFolds(plans: readonly PlanData[]): Folds {
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  const fresh = openAtFirst(plans).filter((key) => !folds.has(key));
  // During the render, so that a row is never drawn closed first.
  if (fresh.length > 0)
    setFolds(new Map([...folds, ...fresh.map((key) => [key, true] as const)]));
  return {
    isOpen: (key) => folds.get(key) ?? false,
    turn: (key) =>
      setFolds((last) => new Map([...last, [key, !(last.get(key) ?? false)]])),
  };
}
