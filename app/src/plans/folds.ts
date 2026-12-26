/** Which rows of the list are open. */
import { useState } from "react";
import { isAct } from "./lanes.ts";
import { currentOf } from "./model.ts";
import type { PlanData } from "./reads.ts";

export const planKey = ({ file }: PlanData) => `plan ${file}`;
export const groupKey = ({ file }: PlanData, group: string) =>
  `group ${file} ${group}`;

/** The current plan, and each group in which a task has begun or needs a person. */
const openAtFirst = (plans: readonly PlanData[]): string[] => {
  const current = currentOf(plans);
  return [
    ...(current === undefined ? [] : [planKey(current)]),
    ...plans.flatMap((plan) =>
      plan.groups
        .filter(({ tasks }) => tasks.some(isAct))
        .map(({ group }) => groupKey(plan, group)),
    ),
  ];
};

export interface Folds {
  readonly isOpen: (key: string) => boolean;
  readonly turn: (key: string) => void;
  readonly open: (keys: readonly string[]) => void;
}

/**
 * What a person opened or closed stays so. What was opened for them stays open too when the task it
 * was opened for finishes: a change of the plan closes no row under the reader.
 * `more` is what else is open as soon as it is there.
 */
export function useFolds(
  plans: readonly PlanData[],
  more: readonly string[] = [],
): Folds {
  const [folds, setFolds] = useState<ReadonlyMap<string, boolean>>(new Map());
  const open = (keys: readonly string[]) =>
    setFolds(
      (last) => new Map([...last, ...keys.map((key) => [key, true] as const)]),
    );
  const fresh = [...openAtFirst(plans), ...more].filter(
    (key) => !folds.has(key),
  );
  // During the render, so that a row is never drawn closed first.
  if (fresh.length > 0) open(fresh);
  return {
    open,
    isOpen: (key) => folds.get(key) ?? false,
    turn: (key) =>
      setFolds((last) => new Map([...last, [key, !(last.get(key) ?? false)]])),
  };
}
