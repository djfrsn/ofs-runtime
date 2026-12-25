/** The usage limit of the mock agent: what it reports of its windows, and a turn it refuses. */
import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { RequestError, type AgentContext } from "@agentclientprotocol/sdk";

const refusalSchema = z.object({
  code: z.number(),
  message: z.string(),
  data: z.unknown(),
});

/**
 * `@refuse <file> <json>`: while `file` exists, fails the turn with the JSON-RPC error `json`; a
 * string is the text of a turn that ends as usual, as Antigravity's does. Gives what to say.
 */
export function refuseWhile(
  cwd: string,
  [file = "", ...json]: string[],
  otherwise: string,
): string {
  if (!existsSync(path.join(cwd, file))) return otherwise;
  const refusal: unknown = JSON.parse(json.join(" "));
  const reply = z.string().safeParse(refusal);
  if (reply.success) return reply.data;
  const { code, message, data } = refusalSchema.parse(refusal);
  throw new RequestError(code, message, data);
}

/** `@quota <json>`: sends the state of its windows, as the Claude and Codex adapters do. */
export async function reportQuota(
  client: AgentContext,
  json: string[],
): Promise<void> {
  const params = z
    .record(z.string(), z.unknown())
    .parse(JSON.parse(json.join(" ")));
  await client.notify("quota/status_update", params);
}
