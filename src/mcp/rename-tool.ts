/**
 * The MCP tool that changes a task's name (`ofs rename`): offered where one is given at the start.
 * Kept apart from `tools.ts` so that file stays small.
 */
import { z } from "zod";
import { MCP_ACTOR } from "../exec/actor.js";
import { renameTask } from "../runtime/rename.js";
import { agentTask, type AgentTask } from "./records.js";
import { taskId, type ToolContext } from "./tools.js";

export const renameSchema = {
  task: taskId,
  name: z
    .string()
    .describe(
      "The new name, one line of at most 100 characters. An empty one takes the name away, and the task is known by its ticket or its request again.",
    ),
};

/** The task as it now is; `renamed` is false when it already had this name. */
export interface RenameTaskResult {
  task: AgentTask;
  renamed: boolean;
}

export function renameTaskTool(
  ctx: ToolContext,
  args: { task: string; name: string },
): RenameTaskResult {
  const { task, renamed } = renameTask(ctx.runtime, args.task, args.name, {
    actor: MCP_ACTOR,
  });
  return { task: agentTask(task), renamed };
}
