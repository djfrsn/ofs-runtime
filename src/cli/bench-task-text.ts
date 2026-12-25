/** The lines `ofs bench` prints of a benchmark task and its checks. */
import type { TaskCheckState, TaskState } from "../measure/task-state-types.js";

const WORDS = {
  passed: "passed",
  failed: "FAILED",
  open: "open",
  decide: "a person decides",
} satisfies Record<TaskCheckState["state"], string>;

const LABELS = {
  names: "names",
  exam: "exam",
  faults: "faults",
  request: "request",
  trial: "try-out",
} satisfies Record<TaskCheckState["check"], string>;

/** One task: how it stands, each check, and what a person has to decide on. */
export function taskStateText(suite: string, state: TaskState): string {
  const { task, checks, gaps } = state;
  const passed = checks.filter((check) => check.state === "passed").length;
  const lines = [
    `${task}: ${passed === checks.length ? "passed every check" : `${passed} of ${checks.length} checks passed`}`,
    ...checks.map(
      ({ check, state: how, text }) =>
        `  ${LABELS[check]}: ${WORDS[how]}${text === "" ? "" : ` (${text})`}`,
    ),
  ];
  if (gaps !== undefined && checks.some((check) => check.state === "decide")) {
    for (const [title, found] of [
      ["the exam asks for, and the request does not say:", gaps.examAsks],
      ["the request asks for, and the exam does not check:", gaps.requestAsks],
    ] as const)
      if (found.length > 0)
        lines.push(`  ${title}`, ...found.map((gap) => `    - ${gap}`));
    lines.push(
      `  decide: ofs bench accept ${suite} ${task} --reason "<why>"   or   ofs bench leave-out ${suite} ${task} --reason "<why>"`,
    );
  }
  return `${lines.join("\n")}\n`;
}
