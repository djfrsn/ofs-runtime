import type { Command } from "commander";
import type { ResolveFlags } from "../actions/resolve.js";
import type { CliCommand } from "../context.js";

/** Adds `--source`, `--refresh` and `--offline` to a command. */
export function withSourceFlags(command: Command): Command {
  return command
    .option(
      "--source <path-or-git>",
      "extra component source, after the factory's x-ofs.sources (repeatable): a directory, owner/repo[#ref] or a git URL",
      (v: string, all: string[]) => [...all, v],
      [],
    )
    .option("--refresh", "fetch git component sources again even when cached")
    .option("--offline", "never fetch; use only cached git component sources");
}

/**
 * `ofs resolve <dir | task>`: one command for two things the word means in this runtime
 * (decision 336). An argument shaped like a task id (`t-k3m9qa`) resolves **a task** a
 * person finished by hand (`../actions/resolve-task.ts`); anything else is a factory folder whose
 * expanded factory is printed. A factory folder whose own name looks like a task id is named as a
 * path (`./t-k3m9qa`).
 *
 * A task may also be named by its **ticket key** (decision 403); `--note`, `--as`, `--confirm` or
 * `--refuse`, which only a task takes, is what says the argument is a task (`../actions/resolve.ts`).
 */
export const resolveCommand: CliCommand = {
  register(program, context) {
    withSourceFlags(
      program
        .command("resolve")
        .description(
          "Resolve shared components and print the expanded factory, or mark a failed task as finished by hand (a task id)",
        )
        .argument(
          "<dir-or-task>",
          "factory root (the directory holding factory.yaml), or the id of a failed or cancelled task (its ticket key with --note)",
        )
        .option("--json", "print the expanded factory, or the task, as JSON")
        .option(
          "--review-rules <file>",
          "a factory: write the default rules of a review to this new file of the factory, to edit",
        )
        .option(
          "--note <text>",
          "a task: why it counts as done (required, kept in the log)",
        )
        .option(
          "--commit <sha>",
          "a task: the commit the work is in, full or abbreviated",
        )
        .option(
          "--confirm <sha>",
          "a task: yes, the near match `ofs show` prints is its work; resolves the task with that commit",
        )
        .option(
          "--refuse <sha>",
          "a task: no, that commit is not its work; it is not offered again",
        )
        .option(
          "--as <delegate>",
          "a task: resolve as a delegate the machine config gives this command for the task's factory (`delegates.<name>.commands`)",
        ),
    ).action(async (target: string, opts: ResolveFlags) => {
      const { resolveAction } = await import("../actions/resolve.js");
      await resolveAction(context, target, opts);
    });
  },
};
