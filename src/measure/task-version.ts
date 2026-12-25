import type { BenchTask } from "./suite.js";
import type { TaskToCheck } from "./task-check.js";
import type { ExamFile } from "./trial-exam.js";
import { taskVersion } from "./trial-facts.js";

/** A task of a suite with its exam, at the version its checks and its trials are of. */
export const withVersion = (
  suite: string,
  task: BenchTask,
  exam: readonly ExamFile[],
): TaskToCheck => ({ suite, task, exam, version: taskVersion(task, exam) });
