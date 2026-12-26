/**
 * `ofs ui [--port <n>] [--no-open] [--theme <file.css>] [--read-only]`: the control room, on this
 * machine, over every registered factory (docs/ui.md). Three flags of old scripts are not in the
 * help: `--next` and a loopback `--host` change nothing and the command says so; any other
 * `--host`, and `--classic`, end with a usage error that names what to use instead.
 *
 * The work is in `../actions/ui.ts`, which this file imports when the command runs. Like
 * `mcp.ts`, neither imports `../shared.js` or `../exit.js` (they reach the human-only module):
 * the server reads `$OFS_HOME` through `ReadHome`, opened read-only, and acts through its acting
 * folder alone, which `--read-only` keeps it from loading.
 * `test/ui/imports.test.ts` checks the import graph.
 */
import type { UiOptions } from "../actions/ui.js";
import type { CliCommand } from "../context.js";
import { DEFAULT_UI_PORT } from "../../ui/server/port.js";

export const uiCommand: CliCommand = {
  register(program, context) {
    program
      .command("ui")
      .description(
        "Serve the control room over every registered factory, on 127.0.0.1; it acts as you, or changes nothing with --read-only",
      )
      .option(
        "--port <n>",
        `port on 127.0.0.1 (default ${DEFAULT_UI_PORT}; 0 picks a free one)`,
      )
      .option("--no-open", "do not open the browser")
      .option(
        "--theme <file.css>",
        "your own theme: a CSS file served at /theme.css, read again on every reload (at most 256 KiB); it sets colours only",
      )
      .option(
        "--read-only",
        "change nothing and record nothing: the page's acting routes are off, and the server's memory is not recorded",
      )
      .addOption(
        program
          .createOption("--classic", "refused: the classic page was removed")
          .hideHelp(),
      )
      .addOption(
        program
          .createOption("--next", "does nothing: the default now")
          .hideHelp(),
      )
      .addOption(
        program
          .createOption("--host <address>", "only this machine's own address")
          .hideHelp(),
      )
      .action(async (opts: UiOptions) => {
        const { uiAction } = await import("../actions/ui.js");
        await uiAction(context, opts);
      });
  },
};

/**
 * `ofs control-room [--port <n>] [--host <address>]`: the control room's server as the child
 * process `ofs start --serve` supervises. Not a command a person runs: `ofs ui` and
 * `ofs start --serve` are. Declared here so that registering it loads no module of its own
 * (`test/cli/startup.test.ts`); like `ofs ui`, it reaches no module that runs a task.
 */
export const controlRoomCommand: CliCommand = {
  register(program, context) {
    program
      .command("control-room", { hidden: true })
      .description(
        "The control room's server as ofs start --serve runs it; serves until its input closes",
      )
      .option("--port <n>", "the port")
      .option("--host <address>", "the address other machines reach it by")
      .option("--read-only", "serve with the acting routes off")
      .action(
        async (opts: { port?: string; host?: string; readOnly?: boolean }) => {
          const { controlRoomAction } = await import(
            "../actions/control-room.js"
          );
          await controlRoomAction(context, opts);
        },
      );
  },
};
