/**
 * Loaded into the scripted agent before it starts (`node --import`): marks that the agent process
 * of a task began and ended, whether it does the task's work or writes its title, and which process
 * started it. The runtime starts an agent in a folder named after the task.
 */
import { agentAt, mark } from "./marks.mjs";

const file = process.env.OFS_STRESS_MARKS;
if (file !== undefined) {
  const about = { ...agentAt(process.cwd()), runner: process.ppid };
  mark(file, { ...about, edge: "begin" });
  process.on("exit", () => mark(file, { ...about, edge: "end" }));
}
