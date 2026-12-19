/**
 * `ofs mcp`: the MCP server over stdio, for the user's own coding agent (docs/mcp.md).
 *
 * This module imports only the server and the runtime assembly, not `../shared.js` or
 * `../exit.js` (those reach the human-only modules), so neither it nor the server's modules
 * import code that answers a gate, cancels or retries a task, and the server registers no tool
 * that does. (The CLI program as a whole still holds the human's commands.) Logs go to stderr;
 * stdout carries protocol messages only.
 */
import { serveStdio } from "../../mcp/server.js";
import { openRuntime, type Runtime } from "../../runtime/runtime.js";
import type { CliCommand } from "../context.js";

export const mcpCommand: CliCommand = {
  register(program, context) {
    program
      .command("mcp")
      .description(
        "Serve the MCP server over stdio (start tasks and read state; no gate answers)",
      )
      .action(async () => {
        let runtime: Runtime | undefined;
        try {
          const { options } = context;
          runtime = openRuntime({
            ...options.runtime,
            ...(options.env ? { env: options.env } : {}),
            ...(options.cwd ? { cwd: options.cwd } : {}),
          });
          await serveStdio({
            runtime,
            log: (line) => context.io.stderr(`ofs mcp: ${line}\n`),
          });
          context.setExitCode(0);
        } catch (error) {
          context.io.stderr(
            `error: ${error instanceof Error ? error.message : String(error)}\n`,
          );
          // Exit code 2: configuration error (the same code as the other commands; see docs/cli.md).
          context.setExitCode(2);
        } finally {
          await runtime?.close();
        }
      });
  },
};
