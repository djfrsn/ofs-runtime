import { shortDigest } from "../../exec/factory-digest.js";
import { getTask, type TaskDetail } from "../../runtime/api.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import {
  formatGate,
  formatRepositories,
  json,
  withRuntime,
} from "../shared.js";
import { resolutionLine } from "./resolve-task.js";

/** The short digest of the factory the task runs under, and whether a change waits. */
function factoryLine(t: TaskDetail): string {
  if (t.factoryDigest === undefined)
    return "none recorded yet (a task created before 0.2.3; the next run records it)";
  const change = t.holds?.find((h) => h.kind === "factory-changed");
  return `${shortDigest(t.factoryDigest)}${change?.to === undefined ? "" : `; a change to ${shortDigest(change.to)} waits to be accepted (ofs accept ${t.id})`}`;
}

/**
 * What the task waits for and is not working on: the due time of the next run of its command
 * stage, and a command of it that asked for a slot of a queue and has not started
 * (docs/execution.md). Nothing when it waits for neither.
 */
function waitLines(t: TaskDetail): string {
  const lines: string[] = [];
  if (t.retryDueAt !== undefined)
    lines.push(`  next run of its command stage: ${t.retryDueAt}\n`);
  if (t.waitingForSlot !== undefined)
    lines.push(`  waiting for a slot: ${t.waitingForSlot.message}\n`);
  return lines.join("");
}

/** `ofs show <task> [--json]`: status, position, open gate, outputs. */
/** The task's documents, one per line under a title; nothing when it has none. */
function documentLines(documents: TaskDetail["documents"]): string {
  if (documents.length === 0) return "";
  const lines = documents.map(
    (d) =>
      `    ${d.name} (${d.kind}, ${d.size} bytes, version ${d.version}, by ${d.by.kind === "person" ? "a person" : `stage ${d.by.stage} visit ${d.by.visit}`}): ${d.title}\n`,
  );
  return `  documents:\n${lines.join("")}`;
}

/**
 * The pull request the runtime delivered and the stack it is in, or nothing when it delivered
 * none. The task a task is on top of is its own line, whether it has delivered yet or not
 * (docs/delivery.md).
 */
function deliveryLine(t: TaskDetail): string {
  const onto =
    t.onto === undefined
      ? ""
      : `  on top of: task ${t.onto.task} (branch ${t.onto.branch})\n`;
  const d = t.delivery;
  if (d === undefined) return onto;
  const draft = d.draft ? "draft" : "ready";
  const stack =
    t.stack === undefined
      ? "  stack: none\n"
      : `  stack: ${t.stack.urls.length} pull requests, bottom to top${t.stack.stack === undefined ? "" : ` (${t.stack.stack})`}\n${t.stack.urls.map((url) => `    ${url}\n`).join("")}`;
  return `${onto}  pull request: ${d.url} (#${d.number}, ${d.head} into ${d.base}, ${draft}, ${d.action} at ${d.at})\n${stack}`;
}

export const showCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("show")
      .description(
        "Show a task: status, position, branches and commits, open gates and outputs",
      )
      .argument("<task>", "task id")
      .option("--json", "print as JSON")
      .action((taskId: string, opts: { json?: boolean }) =>
        withRuntime(context, (runtime) => {
          const t = getTask(runtime, taskId);
          if (opts.json) {
            json(io, t);
            return EXIT.ok;
          }
          io.stdout(`task ${t.id} in ${t.factory.name} (${t.factory.id})\n`);
          io.stdout(`  request: ${t.request}\n`);
          io.stdout(
            `  status: ${t.status}${t.failureReason ? ` (${t.failureReason})` : ""}\n`,
          );
          // A person finished this task's work by hand: the status is unchanged (335).
          if (t.resolved !== undefined)
            io.stdout(`  ${resolutionLine(t.resolved)}\n`);
          io.stdout(waitLines(t));
          // A failed cleanup is not silent: every `x-ofs.finally` step that did not succeed.
          for (const step of t.finallyProblems)
            io.stdout(
              `  finally ${step.name} (after ${step.end}): ${step.result}${step.reason === undefined ? "" : ` — ${step.reason}`}\n`,
            );
          io.stdout(
            `  position: ${t.position.scopes.join(" > ")}: ${t.position.phase}${t.position.stage ? ` ${t.position.stage}` : ""}\n`,
          );
          io.stdout(`  factory digest: ${factoryLine(t)}\n`);
          for (const hold of t.holds ?? [])
            io.stdout(`  held: ${hold.message}\n`);
          io.stdout(`  workspace: ${t.workspace}\n`);
          io.stdout(deliveryLine(t));
          if (t.repositories.length > 0)
            io.stdout(
              `  repositories:\n${formatRepositories(t.repositories, "    ")}`,
            );
          if (t.costUsd !== undefined)
            io.stdout(`  reported cost: ${t.costUsd} USD\n`);
          io.stdout(documentLines(t.documents));
          for (const gate of t.openGates)
            io.stdout(formatGate(gate).replace(/^/gm, "  "));
          const stages = Object.entries(t.outputs);
          if (stages.length > 0) io.stdout("  outputs:\n");
          for (const [stage, o] of stages)
            io.stdout(
              `    ${stage} (visit ${o.visit}): ${JSON.stringify(o.outputs)}\n`,
            );
          return EXIT.ok;
        }),
      );
  },
};
