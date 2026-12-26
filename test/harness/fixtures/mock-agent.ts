/**
 * A scripted ACP agent for deterministic harness tests. Run by Node with type stripping.
 *
 * Environment:
 *   MOCK_STATE_DIR  directory where sessions are persisted (so `session/load` works across processes)
 *   MOCK_LOAD       `0` to not advertise `loadSession`; `no-effort` to omit `effort` from a load;
 *                   `updates` to send a load's options as a `config_option_update` instead
 *   MOCK_HTTP_MCP   `0` to not advertise HTTP MCP servers
 *   MOCK_AUTH       `required` to fail `session/new` with `auth_required`
 *   MOCK_MODEL      the model the session opens on; `<id>-alias` names `<id>` (as Claude's
 *                   `claude-sonnet-4-5` names `sonnet`), and an id it cannot resolve to one of
 *                   its models leaves its own default selected
 *   MOCK_MODELS     `0` for no `model` option; `sticky` to answer a model change and keep the old
 *                   value, `sticky-blind` to do that and ignore `MOCK_MODEL` too;
 *                   `mock-large` offers an extra reasoning level, as agents may do per model
 *   MOCK_EFFORT     `0` for no reasoning level option at all
 *   MOCK_SET_MODE   `<level>`: session modes in place of a `mode` option; switching mode also
 *                   switches the reasoning level to `<level>` and announces it (`mock-config.ts`);
 *                   `MOCK_SET_MODE_MODEL=<model>` makes it switch the model too
 *   MOCK_AFTER_SET  `<level>`: as it answers a reasoning level change, the agent moves to
 *                   `<level>` and announces it, the update sent just before the answer, which
 *                   still holds the level it was asked for (`mock-config.ts`); MOCK_AFTER_NEW:
 *                   the same as it answers `session/new`
 *   MOCK_ECHO       `1` to repeat each answer to a change of an option as a `config_option_update`,
 *                   sent as the next change is asked for (`mock-config.ts`)
 *   MOCK_EXIT       an exit code to exit with at once, before answering anything
 *   MOCK_CHILD      `1` to start a long-lived child process in the agent's process group (like the
 *                   Claude adapter's agent CLI), which outlives the agent unless it is signalled;
 *                   `apart:<ms>` for one outside that group, for that long; `tree:<file>` for one of
 *                   each, the second with a child of its own (`mock-folder.ts`)
 *   MOCK_STEER      `1`: it takes a message during a turn and says so; `starts`: it starts a turn of its
 *                   own with one that comes while none runs; `refuses`: it says so and fails each
 *                   (`mock-steer.ts`)
 *   MOCK_STEER_LIKE whose reports of its model calls it copies in such a turn (`mock-steer.ts`)
 *   MOCK_FOLDER     `kept`: the folder it is started in cannot be removed (`mock-folder.ts`)
 *
 * Prompt directives (every `@write` line runs first; then the last other line starting with `@` decides):
 *   @write <path> <text>   write <text> (`\n` for a line break) to <path> in the session's cwd
 *   @until <file>          hold the turn until <file> exists, after the `@write` lines (`mock-until.ts`)
 *   @result <json>         reply with an `ofs-result` block holding <json>
 *   @model-error           fail the turn like an agent whose model does not exist
 *   @echo            reply with the full prompt text received
 *   @env             reply with the sorted names (never values) of environment variables
 *   @read <path>...  reply with each file's text, read without asking (`mock-read.ts`)
 *   @serve           start the session's stdio MCP servers, reply with what each says (`mock-read.ts`)
 *   @pid             reply with the agent's process id
 *   @history         reply with the prompts of earlier turns in this session
 *   @meta            reply with the `_meta` and MCP server names of session/new or session/load
 *   @config          reply with the current config option values
 *   @effort <level> [later|crash]  switch its own reasoning level and report it, `later` between turns, `crash` then die (`mock-effort.ts`)
 *   @tool <kind> <command-or-path>   ask permission for a tool call, then reply ALLOWED or DENIED
 *   @tool-ends <kind> <command-or-path>  the same, but a refusal ends the turn with no reply (`\n` for a line break)
 *   @tick <count> <gapMs>      send <count> session updates (a different kind each time) <gapMs> apart until finished or cancelled
 *   @calls <step>...           tool calls over time: `+a` reports call `a` as pending, `-a` as completed, `!a` as failed, a number waits that many ms
 *   @tool-hang <title>         report an `execute` tool call as pending, then wait for ever (a command that hangs)
 *   @permission-hang <command> ask permission for an `execute` tool call (nothing else), then wait for ever
 *   @steered <when> [<kind> <path>]  wait for a message into the turn, then reply with it (`mock-steer.ts`)
 *   @sleep [ready]   wait until cancelled, optionally sending a readiness message
 *   @hang            ignore cancellation and never answer
 *   @crash           exit with code 3
 *   @auth            reply like an agent that is not signed in
 *   @refuse <file> <json>, @quota <json>  a refused turn, else @history; the windows of its usage limit (`mock-limit.ts`)
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  agent,
  ndJsonStream,
  RequestError,
  type AgentContext,
  type McpServer,
  type SessionUpdate,
} from "@agentclientprotocol/sdk";
import {
  configOptions,
  echoed,
  keepsItsModel,
  LOADED_KEY,
  mockCapabilities,
  openingConfig,
  resolveModel,
  changeAfter,
  sessionModes,
  switchMode,
} from "./mock-config.ts";
import { keepFolder, startChild } from "./mock-folder.ts";
import { changeEffort } from "./mock-effort.ts";
import { refuseWhile, reportQuota } from "./mock-limit.ts";
import {
  cancelOwnTurn,
  steerable,
  steerAnswer,
  steered,
  steerMeta,
} from "./mock-steer.ts";
import { ticks } from "./mock-ticks.ts";
import { askTool } from "./mock-tool.ts";
import { readUnasked, serverLines } from "./mock-read.ts";
import { heldUntil } from "./mock-until.ts";
import { reportedUsage } from "./mock-usage.ts";

/** A session as the mock agent saves it in its state folder. */
const mockSessionSchema = z.object({
  id: z.string(),
  cwd: z.string(),
  prompts: z.array(z.string()),
  config: z.record(z.string(), z.string()),
  meta: z.unknown(),
  mcp: z.array(z.string()),
  cost: z.number(),
});

type MockSession = z.output<typeof mockSessionSchema>;

if (process.env["MOCK_EXIT"] !== undefined)
  process.exit(Number(process.env["MOCK_EXIT"]));

const stateDir = process.env["MOCK_STATE_DIR"] ?? "";
const sessions = new Map<string, MockSession>();
/** The MCP servers each session was opened with, for `@serve`. */
const started = new Map<string, McpServer[]>();
startChild(process.env["MOCK_CHILD"]);
keepFolder(process.env["MOCK_FOLDER"]);
const cancels = new Map<string, () => void>();

function statePath(id: string): string {
  return path.join(stateDir, `${id}.json`);
}

function save(session: MockSession): void {
  if (!stateDir) return;
  mkdirSync(stateDir, { recursive: true });
  writeFileSync(statePath(session.id), JSON.stringify(session));
}

function restore(id: string): MockSession | undefined {
  if (!stateDir) return undefined;
  try {
    const parsed = mockSessionSchema.safeParse(
      JSON.parse(readFileSync(statePath(id), "utf8")),
    );
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

async function update(
  client: AgentContext,
  sessionId: string,
  u: SessionUpdate,
): Promise<void> {
  await client.notify("session/update", { sessionId, update: u });
}

async function say(
  client: AgentContext,
  sessionId: string,
  text: string,
): Promise<void> {
  await update(client, sessionId, {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text },
  });
}

/** `@calls <step>...`: tool calls that start and end when the prompt says, so two can overlap. */
async function calls(
  client: AgentContext,
  sessionId: string,
  steps: string[],
): Promise<void> {
  for (const step of steps) {
    const toolCallId = step.slice(1);
    if (/^\d+$/.test(step))
      await new Promise((resolve) => setTimeout(resolve, Number(step)));
    else if (step.startsWith("+"))
      await update(client, sessionId, {
        sessionUpdate: "tool_call",
        toolCallId,
        title: `execute ${toolCallId}`,
        kind: "execute",
        status: "pending",
        rawInput: { command: toolCallId },
      });
    else
      await update(client, sessionId, {
        sessionUpdate: "tool_call_update",
        toolCallId,
        status: step.startsWith("!") ? "failed" : "completed",
      });
  }
}

/** `@tool-hang <title>`: a tool call reported as pending whose command never returns. */
async function toolHang(
  client: AgentContext,
  sessionId: string,
  title: string,
): Promise<void> {
  await update(client, sessionId, {
    sessionUpdate: "tool_call",
    toolCallId: randomUUID(),
    title,
    kind: "execute",
    status: "pending",
  });
  await new Promise(() => undefined);
}

/** `@permission-hang <command>`: a permission request as the turn's only activity. */
async function permissionHang(
  client: AgentContext,
  sessionId: string,
  command: string,
): Promise<void> {
  await client.request("session/request_permission", {
    sessionId,
    toolCall: {
      toolCallId: randomUUID(),
      title: `execute ${command}`,
      kind: "execute",
      rawInput: { command },
    },
    options: [
      { optionId: "yes", name: "Allow", kind: "allow_once" },
      { optionId: "no", name: "Deny", kind: "reject_once" },
    ],
  });
  await new Promise(() => undefined);
}

async function sleepUntilCancelled(
  client: AgentContext,
  sessionId: string,
  readiness: string | undefined,
): Promise<void> {
  const cancelled = new Promise<void>((resolve) =>
    cancels.set(sessionId, resolve),
  );
  try {
    if (readiness !== undefined) await say(client, sessionId, readiness);
    await cancelled;
  } finally {
    cancels.delete(sessionId);
  }
}

const app = agent({ name: "mock-agent" })
  .onRequest("initialize", () => ({
    protocolVersion: 1,
    agentCapabilities: mockCapabilities(),
    authMethods: [],
    ...steerMeta(),
  }))
  .onRequest("_session/steering", steerable, ({ params }) =>
    steerAnswer(params),
  )
  .onRequest("session/new", async ({ params, client }) => {
    if (process.env["MOCK_AUTH"] === "required")
      throw RequestError.authRequired();
    const session: MockSession = {
      id: randomUUID(),
      cwd: params.cwd,
      prompts: [],
      config: openingConfig(),
      meta: params._meta ?? null,
      mcp: params.mcpServers.map((s) => s.name),
      cost: 0,
    };
    sessions.set(session.id, session);
    started.set(session.id, params.mcpServers);
    save(session);
    const answer = {
      sessionId: session.id,
      configOptions: configOptions(session.config),
      ...sessionModes(),
    };
    const after = changeAfter(session.config, "new");
    if (after) await update(client, session.id, after);
    return answer;
  })
  .onRequest("session/set_mode", async ({ params, client }) => {
    const session = sessions.get(params.sessionId);
    if (!session) throw RequestError.resourceNotFound(params.sessionId);
    const announced = switchMode(session.config, params.modeId);
    if (announced) await update(client, session.id, announced);
    return {};
  })
  .onRequest("session/load", async ({ params, client }) => {
    if (process.env["MOCK_LOAD"] === "0")
      throw RequestError.methodNotFound("session/load");
    const session = restore(params.sessionId);
    if (!session) throw RequestError.resourceNotFound(params.sessionId);
    session.meta = params._meta ?? null;
    session.mcp = params.mcpServers.map((s) => s.name);
    // The session is continued from disk: `MOCK_LOAD=no-effort` leaves its reasoning option
    // out from here on, as ACP lets a load report fewer options than `session/new` did.
    session.config = { ...openingConfig(), [LOADED_KEY]: "1" };
    sessions.set(session.id, session);
    // Replay the history, as ACP requires.
    for (const prompt of session.prompts) {
      await update(client, session.id, {
        sessionUpdate: "user_message_chunk",
        content: { type: "text", text: prompt },
      });
      await say(
        client,
        session.id,
        `(replayed answer to: ${prompt.slice(0, 20)})`,
      );
    }
    // `MOCK_LOAD=updates`: the options come as a `config_option_update` during the load, and the
    // answer leaves its optional `configOptions` out.
    if (process.env["MOCK_LOAD"] === "updates") {
      await update(client, session.id, {
        sessionUpdate: "config_option_update",
        configOptions: configOptions(session.config),
      });
      return {};
    }
    return { configOptions: configOptions(session.config) };
  })
  .onRequest("session/set_config_option", async ({ params, client }) => {
    const session = sessions.get(params.sessionId);
    if (!session) throw RequestError.resourceNotFound(params.sessionId);
    const echo = echoed(session.config);
    if (echo) await update(client, session.id, echo);
    const option = configOptions(session.config).find(
      (o) => o.id === params.configId,
    );
    // A model may be asked for under another name, which this agent resolves to the one it
    // reports; any other option takes the value as it is. An id it cannot resolve is refused.
    const value =
      params.configId === "model"
        ? resolveModel(String(params.value))
        : String(params.value);
    const choices = option?.type === "select" ? option.options : [];
    if (!choices.some((o) => "value" in o && o.value === value))
      throw RequestError.invalidParams(
        { value: params.value },
        `unknown value ${String(params.value)}`,
      );
    // `sticky`: answer a **model** change as if it was taken, and keep the value it had.
    if (!(keepsItsModel() && params.configId === "model"))
      session.config[params.configId] = value;
    const answer = { configOptions: configOptions(session.config) };
    const after = changeAfter(session.config, params.configId);
    if (after) await update(client, session.id, after);
    return answer;
  })
  .onNotification("session/cancel", ({ params }) => {
    cancels.get(params.sessionId)?.();
    cancelOwnTurn(params.sessionId);
  })
  .onRequest("session/prompt", async ({ params, client }) => {
    const session = sessions.get(params.sessionId);
    if (!session) throw RequestError.resourceNotFound(params.sessionId);
    const text = params.prompt
      .map((b) => (b.type === "text" ? b.text : ""))
      .join("");
    const lines = text.split("\n");
    for (const line of lines.filter((l) => l.startsWith("@write "))) {
      const [, file = "out.txt", ...words] = line.split(" ");
      const target = path.join(session.cwd, file);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, words.join(" ").replaceAll("\\n", "\n"));
    }
    await heldUntil(lines);
    const directive =
      lines.filter((l) => /^@(?!(write|until) )/.test(l)).pop() ?? "@echo";
    const [command = "@echo", ...rest] = directive.split(" ");
    const earlier = [...session.prompts];
    session.prompts.push(text);
    session.cost += 0.01;
    save(session);
    let stopReason: "end_turn" | "cancelled" = "end_turn";

    switch (command) {
      case "@echo":
        await say(client, session.id, `PROMPT:${text}`);
        break;
      case "@env": {
        const names = Object.keys(process.env).toSorted();
        await say(client, session.id, JSON.stringify(names));
        break;
      }
      case "@read":
        await say(client, session.id, readUnasked(rest));
        break;
      case "@serve":
        await say(
          client,
          session.id,
          serverLines(started.get(session.id) ?? []),
        );
        break;
      case "@pid":
        await say(client, session.id, String(process.pid));
        break;
      case "@quota":
        await reportQuota(client, rest);
        break;
      case "@refuse":
        await say(
          client,
          session.id,
          refuseWhile(session.cwd, rest, JSON.stringify(earlier)),
        );
        break;
      case "@history":
        await say(client, session.id, JSON.stringify(earlier));
        break;
      case "@meta":
        await say(
          client,
          session.id,
          JSON.stringify({ meta: session.meta, mcp: session.mcp }),
        );
        break;
      case "@config":
        await say(client, session.id, JSON.stringify(session.config));
        break;
      case "@effort":
        await changeEffort(client, session, rest, () => save(session));
        break;
      case "@tool":
        await askTool(client, session.id, rest);
        break;
      case "@tool-ends":
        await askTool(client, session.id, rest, true);
        break;
      case "@tick":
        stopReason = await ticks(client, session.id, rest, cancels);
        break;
      case "@calls":
        await calls(client, session.id, rest);
        break;
      case "@tool-hang":
        await toolHang(client, session.id, rest.join(" "));
        break;
      case "@permission-hang":
        await permissionHang(client, session.id, rest.join(" "));
        break;
      case "@steered":
        await steered(client, session.id, rest, cancels);
        break;
      case "@sleep":
        await sleepUntilCancelled(client, session.id, rest[0]);
        stopReason = "cancelled";
        break;
      case "@hang":
        await new Promise(() => undefined);
        break;
      case "@crash":
        process.exit(3);
      case "@result":
        await say(
          client,
          session.id,
          `Done.\n\n\`\`\`ofs-result\n${rest.join(" ")}\n\`\`\`\n`,
        );
        break;
      case "@model-error":
        throw RequestError.invalidParams(
          { model: session.config["model"] ?? "" },
          "model not found: there is no such model, or you do not have access to it",
        );
      case "@auth":
        await say(client, session.id, "Not logged in · Please run /login");
        break;
      // An agent that reports tokens with a cached split and no cost at all (like `codex`).
      case "@tokens-only":
        await say(client, session.id, "tokens but no cost");
        break;
      default:
        await say(client, session.id, `unknown directive ${command}`);
    }
    const tokensOnly = command === "@tokens-only";
    if (!tokensOnly)
      await update(client, session.id, {
        sessionUpdate: "usage_update",
        used: 100,
        size: 1000,
        cost: { amount: session.cost, currency: "USD" },
      });
    return { stopReason, usage: reportedUsage(tokensOnly) };
  });

const stream = ndJsonStream(
  Writable.toWeb(process.stdout) as WritableStream<Uint8Array>,
  Readable.toWeb(process.stdin) as ReadableStream<Uint8Array>,
);
const connection = app.connect(stream);
void connection.closed.then(() => process.exit(0));
