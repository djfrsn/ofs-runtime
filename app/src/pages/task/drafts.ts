/** The names of the drafts a person leaves at a task: a message, a reason or a note, and at a gate. */
import type { TaskCommand } from "../../data/acts.ts";
import type { TaskData } from "./reads.ts";

/** Of the words that go with a command for the task; those of a message are for one worker. */
export const taskDraft = (
  {
    id,
    factory,
  }: Pick<TaskData, "id"> & {
    readonly factory: Pick<TaskData["factory"], "id">;
  },
  act: TaskCommand["act"],
  worker?: string,
) =>
  ["task", factory.id, id, act, ...(worker === undefined ? [] : [worker])].join(
    ":",
  );

/** Of what is wrong with the change of a completed task. */
export const bugDraft = ({ id, factory }: Pick<TaskData, "id" | "factory">) =>
  ["task", factory.id, id, "bug"].join(":");

/** Of the note of a gate's answer, on the page of its task and in the Inbox alike. */
export const gateDraft = (factory: string, gate: string) =>
  `gate:${factory}:${gate}:note`;
