/** What the row of a task says of its application's guarantees: nothing while there is nothing to see. */
import type { LongRow } from "../../kit/long-rows.tsx";
import type { TaskData } from "./reads.ts";

/** The last run broke some; or, once the task is complete, kept every one. */
export function guaranteesOf({
  guarantees,
  status,
}: Pick<TaskData, "guarantees" | "status">): Pick<LongRow, "guarantees"> {
  if (guarantees === undefined) return {};
  const { kept, broken, error } = guarantees;
  if (broken > 0) {
    const text =
      broken === 1 ? "Guarantee broke" : `${broken} guarantees broke`;
    return { guarantees: { end: "broken", text } };
  }
  return status === "completed" && kept > 0 && error === 0
    ? { guarantees: { end: "kept", text: `${kept} kept` } }
    : {};
}
