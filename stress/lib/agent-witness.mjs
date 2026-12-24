/**
 * Loaded into the scripted agent before it starts (`node --import`): marks that the agent process
 * of a task began and ended. The runtime starts an agent in the task's workspace, a folder named
 * after the task.
 */
import { mark } from "./marks.mjs";

const file = process.env.OFS_STRESS_MARKS;
if (file !== undefined) {
  const task = /\bt-[a-z0-9]{6,}\b/.exec(process.cwd())?.[0];
  mark(file, { what: "agent", edge: "begin", task });
  process.on("exit", () => mark(file, { what: "agent", edge: "end", task }));
}
