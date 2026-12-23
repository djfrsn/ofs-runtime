/**
 * `ofs ui [--port <n>] [--no-open] [--theme <file.css>] [--next [--host <address>] [--read-only]]`:
 * the control room, a local web page over every registered factory (docs/ui.md).
 *
 * The work is in `../actions/ui.ts`, which this file imports when the command runs. Like
 * `mcp.ts`, neither imports `../shared.js` or `../exit.js` (they reach the human-only module):
 * the server reads `$OFS_HOME` through `ReadHome`, opened read-only, and cannot cancel, retry or
 * run a task. The server of `--next` answers a gate, through its acting folder alone and not at
 * all with `--read-only`. `test/ui/imports.test.ts` checks the import graph.
 */
import type { UiOptions } from "../actions/ui.js";
import type { CliCommand } from "../context.js";
import { DEFAULT_UI_PORT } from "../../ui/server/port.js";

export const uiCommand: CliCommand = {
  register(program, context) {
    program
      .command("ui")
      .description(
        "Serve the control room: a read-only web page over every registered factory, on 127.0.0.1",
      )
      .option(
        "--port <n>",
        `port on 127.0.0.1 (default ${DEFAULT_UI_PORT}; 0 picks a free one)`,
      )
      .option("--no-open", "do not open the browser")
      .option(
        "--theme <file.css>",
        "your own theme: a CSS file served at /theme.css, read again on every reload (at most 256 KiB); with --next it sets colours only",
      )
      .option(
        "--next",
        "serve the new control room, which is being built beside this one",
      )
      .option(
        "--host <address>",
        "with --next: the address to listen on; only this machine's own (127.0.0.1, ::1, localhost)",
      )
      .option(
        "--read-only",
        "with --next: change nothing; the page's acting routes are off (ofs ui without --next never acts)",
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
