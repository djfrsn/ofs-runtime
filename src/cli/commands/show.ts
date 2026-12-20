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
 * The documents the last delivery published on the pull request, one per line, and the ones it
 * left out with the reason (docs/delivery.md). Nothing when the stage publishes none.
 */
function artifactLines(artifacts: TaskDetail["artifacts"]): string {
  if (artifacts === undefined || artifacts.length === 0) return "";
  const lines = artifacts.map((a) =>
    a.result === undefined
      ? `    not published: ${a.name} (${a.kind}, ${a.bytes} bytes, ${a.cause}): ${a.reason}\n`
      : `    ${a.name} (${a.kind}, ${a.type}, ${a.bytes} bytes, ${a.result})\n`,
  );
  return `  artifacts:\n${lines.join("")}`;
}

/**
 * The reasoning levels the task's agent turns ran at, with the turns at each: one line that
 * answers whether the agents of this task ran at the level the factory asks for.
 */
function effortLine(effort: TaskDetail["effort"]): string {
  if (effort.length === 0) return "";
  const parts = effort.map(
    (e) => `${e.effort} on ${e.turns} turn${e.turns === 1 ? "" : "s"}`,
  );
  return `  reasoning effort: ${parts.join(", ")}\n`;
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
  return `${onto}  pull request: ${d.url} (#${d.number}, ${d.head} into ${d.base}, ${draft}, ${d.action} at ${d.at})\n${stack}${artifactLines(t.artifacts)}`;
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
          if (t.retryDueAt !== undefined)
            io.stdout(`  next run of its command stage: ${t.retryDueAt}\n`);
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
          io.stdout(effortLine(t.effort));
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
