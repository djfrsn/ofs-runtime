/**
 * `@read <path>...` of the scripted agent in `mock-agent.ts`: it reads files straight from the disk
 * and asks nobody, as an agent does that sends no permission requests, or a script an agent wrote.
 */
import { spawnSync } from "node:child_process";

/** Read by a program the agent starts, so that its children are held to the same. */
const READ = `
const { readFileSync } = require("node:fs");
const read = (file) => { try { return readFileSync(file, "utf8"); } catch (e) { return "no: " + e.code; } };
console.log(JSON.stringify(process.argv.slice(1).map(read)));
`;

interface Program {
  command: string;
  args: string[];
}

/** `@serve`: the first line each stdio MCP server of the session says, as a JSON list. */
export const serverLines = (servers: readonly (Program | object)[]): string =>
  JSON.stringify(
    servers
      .flatMap((server) =>
        "command" in server
          ? [spawnSync(server.command, server.args, { encoding: "utf8" })]
          : [],
      )
      .map(({ stdout, status }) => stdout.trim() || `no: ${status}`),
  );

/** The text of each file, or `no: <code>`, as a JSON list. */
export const readUnasked = (files: readonly string[]): string =>
  spawnSync(process.execPath, ["-e", READ, ...files], {
    encoding: "utf8",
  }).stdout.trim();
