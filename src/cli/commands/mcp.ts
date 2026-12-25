/**
 * `ofs mcp`: the MCP server over stdio, for the user's own coding agent (docs/mcp.md). The work
 * is in `../actions/mcp.ts`, which this file imports when the command runs; neither reaches
 * `../shared.js` or `../exit.js` (those reach the human-only modules), so the server registers
 * no tool that answers a gate, cancels or retries a task (`test/mcp/imports.test.ts` walks both).
 */
import type { CliCommand } from "../context.js";

export const mcpCommand: CliCommand = {
  register(program, context) {
    program
      .command("mcp")
      .description(
        "Serve the MCP server over stdio (start and rename tasks, read state; no gate answers)",
      )
      .action(async () => {
        const { mcpAction } = await import("../actions/mcp.js");
        await mcpAction(context);
      });
  },
};
