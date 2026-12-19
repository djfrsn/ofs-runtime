/**
 * `ofs mcp` through the built binary, over stdio, with an empty `OFS_HOME`: a real MCP client
 * lists the tools and calls them; stdout carries protocol messages only; the process exits when
 * the client closes its stdin.
 */
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { CallToolResultSchema } from "@modelcontextprotocol/sdk/types.js";
import { beforeAll, describe, expect, it } from "vitest";
import { useTemp } from "../runtime/helpers.js";
import { homeEnv } from "./helpers.js";

const REPO = fileURLToPath(new URL("../..", import.meta.url));
/** Built into a folder of its own (other test files build `dist/` at the same time), inside node_modules so dependencies resolve. */
const PKG = join(REPO, "node_modules", ".cache", "ofs-mcp-test");
const MAIN = join(PKG, "dist", "cli", "main.js");
const temp = useTemp();

function stringEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter(
      (e): e is [string, string] => e[1] !== undefined,
    ),
  );
}

describe("ofs mcp (built binary, stdio)", () => {
  beforeAll(() => {
    rmSync(PKG, { recursive: true, force: true });
    mkdirSync(PKG, { recursive: true });
    symlinkSync(join(REPO, "schemas"), join(PKG, "schemas"), "dir");
    symlinkSync(join(REPO, "package.json"), join(PKG, "package.json"));
    execFileSync(
      process.execPath,
      [
        join(REPO, "node_modules/typescript/bin/tsc"),
        "-p",
        "tsconfig.build.json",
        "--outDir",
        join(PKG, "dist"),
      ],
      { cwd: REPO, stdio: "pipe" },
    );
  }, 120_000);

  it("serves the tools to a real client with an empty OFS_HOME", async () => {
    const home = join(temp("home"), "not-created-yet");
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [MAIN, "mcp"],
      env: stringEnv(homeEnv(home)),
      cwd: temp("cwd"),
      stderr: "pipe",
    });
    let stderr = "";
    transport.stderr?.on(
      "data",
      (chunk: Buffer) => void (stderr += chunk.toString()),
    );
    const client = new Client({ name: "ofs-binary-test", version: "0.0.0" });
    await client.connect(transport);
    try {
      expect(client.getServerVersion()).toMatchObject({ name: "ofs" });
      expect(client.getInstructions()).toContain(
        "Never run ofs answer, ofs cancel or ofs retry yourself",
      );
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name).toSorted()).toEqual([
        "get_task",
        "get_task_log",
        "list_factories",
        "list_gates",
        "list_tasks",
        "start_task",
      ]);
      const result = CallToolResultSchema.parse(
        await client.callTool({ name: "list_factories", arguments: {} }),
      );
      const text =
        result.content[0]?.type === "text" ? result.content[0].text : "";
      expect(JSON.parse(text)).toMatchObject({ factories: [] });
      expect(text).toContain("ofs register");
      const start = CallToolResultSchema.parse(
        await client.callTool({
          name: "start_task",
          arguments: { request: "x", cwd: home },
        }),
      );
      expect(start.isError).toBe(true);
    } finally {
      await client.close();
    }
    expect(stderr).toBe("");
  });

  it("writes only protocol messages to stdout and exits 0 when stdin closes", async () => {
    const home = temp("home");
    const child = spawn(process.execPath, [MAIN, "mcp"], {
      env: homeEnv(home),
      cwd: temp("cwd"),
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (c: Buffer) => void (stdout += c.toString()));
    child.stderr.on("data", (c: Buffer) => void (stderr += c.toString()));
    const exited = new Promise<number | null>((resolve) =>
      child.on("exit", (code) => resolve(code)),
    );
    const send = (message: unknown) =>
      child.stdin.write(JSON.stringify(message) + "\n");
    send({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "raw", version: "0" },
      },
    });
    send({ jsonrpc: "2.0", method: "notifications/initialized" });
    send({ jsonrpc: "2.0", id: 2, method: "tools/list" });
    const deadline = Date.now() + 15_000;
    while (!stdout.includes('"id":2') && Date.now() < deadline)
      await new Promise((r) => setTimeout(r, 25));
    child.stdin.end();
    const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
    const code = await exited;
    clearTimeout(timer);
    expect(code).toBe(0);
    const lines = stdout.split("\n").filter((l) => l !== "");
    expect(lines.length).toBe(2);
    for (const line of lines)
      expect(JSON.parse(line)).toMatchObject({ jsonrpc: "2.0" });
    expect(stderr).toBe("");
  }, 30_000);
});
