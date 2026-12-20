/**
 * The outputs a delivering stage ends with. The turn writes the words of the description
 * (`DELIVER_OUTPUT_SCHEMA`); the runtime adds the pull request it opened or updated, so a stage
 * after the delivery is given its address in its prompt like any other output of an earlier stage
 * and never has to ask `gh` for it (docs/delivery.md, decision 353).
 */
import { z } from "zod";
import type { Json } from "../model/types.js";

/** The key the runtime adds. It is not in the schema the stage's reply is checked against. */
export const PULL_REQUEST_OUTPUT = "pullRequest";

const JsonObjectSchema = z.record(z.string(), z.json());

/**
 * `outputs` with the pull request's URL added. Without a URL (a stage that delivers nothing, a
 * delivery that did not finish) the outputs are returned as they are, and so are outputs that are
 * not a JSON object — the runtime adds nothing to a shape it did not accept.
 */
export function withPullRequest(outputs: Json, url: string | undefined): Json {
  if (url === undefined) return outputs;
  const object = JsonObjectSchema.safeParse(outputs);
  if (!object.success) return outputs;
  return { ...object.data, [PULL_REQUEST_OUTPUT]: url };
}
