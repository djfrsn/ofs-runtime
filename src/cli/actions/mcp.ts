/**
 * The work of `ofs mcp`: the MCP server over stdio, for the user's own coding agent
 * (docs/mcp.md). `src/cli/commands/mcp.ts` declares the command and imports this module when it
 * runs.
 *
 * This module imports only the server and the runtime assembly, not `../shared.js` or
 * `../exit.js` (those reach the human-only modules), so neither it nor the server's modules
 * import code that answers a gate, cancels or retries a task, and the server registers no tool
 * that does. (The CLI program as a whole still holds the human's commands.) Logs go to stderr;
 * stdout carries protocol messages only.
 */
import { serveStdio } from "../../mcp/server.js";
import { openRuntime, type Runtime } from "../../runtime/runtime.js";
import { invocationRuntimeOptions, type CliContext } from "../context.js";

export async function mcpAction(context: CliContext): Promise<void> {
  let runtime: Runtime | undefined;
  try {
    runtime = openRuntime(invocationRuntimeOptions(context.options));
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
}
