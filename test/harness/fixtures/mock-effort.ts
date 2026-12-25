/**
 * `@effort <level> [later|crash]` of the scripted agent in `mock-agent.ts`: the agent changes its
 * own reasoning level and says so with a `config_option_update`, as an agent may on a live session.
 * `crash`: it then dies before the turn ends.
 * `later`: the turn ends first, and the change comes between turns, once the test has written
 * `effort-go` in the agent's state folder; when it is sent the agent writes `effort-sent` (holding
 * the level) there, so a test can wait for it before the next turn.
 */
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { AgentContext, SessionUpdate } from "@agentclientprotocol/sdk";
import { configOptions, type MockConfig } from "./mock-config.ts";

/** The part of a mock session this reads and changes. */
interface EffortSession {
  id: string;
  config: MockConfig;
}

interface EffortChange {
  level: string | undefined;
  when: string | undefined;
  /** Saves the session to the state folder. */
  save: () => void;
}

async function send(
  client: AgentContext,
  sessionId: string,
  update: SessionUpdate,
): Promise<void> {
  await client.notify("session/update", { sessionId, update });
}

async function say(client: AgentContext, sessionId: string, text: string) {
  await send(client, sessionId, {
    sessionUpdate: "agent_message_chunk",
    content: { type: "text", text },
  });
}

/** Switches the level now and announces it. */
async function switchLevel(
  client: AgentContext,
  session: EffortSession,
  change: EffortChange,
): Promise<string> {
  const level = change.level ?? "low";
  session.config["effort"] = level;
  change.save();
  await send(client, session.id, {
    sessionUpdate: "config_option_update",
    configOptions: configOptions(session.config),
  });
  return level;
}

/** `@effort <level> [later]`; `args` are the directive's words after `@effort`. */
export async function changeEffort(
  client: AgentContext,
  session: EffortSession,
  args: string[],
  save: () => void,
): Promise<void> {
  const change: EffortChange = { level: args[0], when: args[1], save };
  const stateDir = process.env["MOCK_STATE_DIR"] ?? "";
  if (change.when === "crash") {
    await switchLevel(client, session, change);
    // Let the update reach the driver before the agent dies mid-turn.
    setTimeout(() => process.exit(3), 50);
    return new Promise(() => undefined);
  }
  if (change.when !== "later") {
    await switchLevel(client, session, change);
    await say(client, session.id, "EFFORT");
    return;
  }
  // The test says when: only it knows that the driver has read the end of this turn.
  const look = setInterval(() => {
    if (!existsSync(path.join(stateDir, "effort-go"))) return;
    clearInterval(look);
    void switchLevel(client, session, change).then((level) =>
      writeFileSync(path.join(stateDir, "effort-sent"), level),
    );
  }, 5);
  await say(client, session.id, "LATER");
}
