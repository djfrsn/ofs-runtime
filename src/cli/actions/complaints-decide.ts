/** The work of `ofs complaints dismiss`, `take-out` and `fix`, which a person runs; `src/cli/commands/complaints.ts` declares them. */
import {
  dismissComplaints,
  fixComplaints,
  takeComplaintOut,
} from "../../runtime/human.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { json, withRuntime } from "../shared.js";
import { fixText, type ComplaintsFlags } from "./complaints.js";

export function dismissComplaintsAction(
  context: CliContext,
  group: string,
  flags: ComplaintsFlags & { reason?: string },
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const terminal = humanTerminal(context, runtime, "dismiss complaints");
    const request: Parameters<typeof dismissComplaints>[2] = {};
    if (flags.factory !== undefined) request.factory = flags.factory;
    if (flags.reason !== undefined) request.reason = flags.reason;
    const done = await dismissComplaints(runtime, group, request, terminal);
    if (flags.json) json(context.io, done);
    else
      context.io.stdout(
        done.changed
          ? `dismissed ${group}; it is back when a new complaint of it comes in\n`
          : `${group} is dismissed already (${done.group.dismissed?.at ?? ""})\n`,
      );
    return EXIT.ok;
  });
}

export function takeOutAction(
  context: CliContext,
  complaint: string,
  flags: ComplaintsFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const terminal = humanTerminal(
      context,
      runtime,
      "take a complaint out of its group",
    );
    const request =
      flags.factory === undefined ? {} : { factory: flags.factory };
    const done = await takeComplaintOut(runtime, complaint, request, terminal);
    if (flags.json) json(context.io, done);
    else
      context.io.stdout(
        done.changed
          ? `took ${complaint} out of ${done.from}; it is ${done.group} now\n`
          : `${complaint} is alone in ${done.from} already\n`,
      );
    return EXIT.ok;
  });
}

export function fixComplaintsAction(
  context: CliContext,
  group: string,
  flags: ComplaintsFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const terminal = humanTerminal(
      context,
      runtime,
      "start a fix of complaints",
    );
    const request =
      flags.factory === undefined ? {} : { factory: flags.factory };
    const done = await fixComplaints(runtime, group, request, terminal);
    if (flags.json) {
      json(context.io, done);
      return EXIT.ok;
    }
    const lines = [
      done.started
        ? `task ${done.fix.taskId} started to fix ${group}`
        : `${group}: ${fixText(done.fix)}; no second one was started`,
    ];
    if (!done.runnerAlive && done.fix.status === "queued")
      lines.push(
        "no runner is running: the task waits until one is on; start one with: ofs start",
      );
    context.io.stdout(`${lines.join("\n")}\n`);
    return EXIT.ok;
  });
}
