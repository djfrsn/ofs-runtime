/**
 * The outputs a delivering stage ends with. The turn writes the words of the description
 * (`DELIVER_OUTPUT_SCHEMA`); the runtime adds the pull request it opened or updated, so a stage
 * after the delivery is given its address in its prompt like any other output of an earlier stage
 * and never has to ask `gh` for it (docs/delivery.md, decision 353). When there was nothing to
 * deliver it adds that instead, which an edge can read (D-nothing-to-deliver-2).
 */
import { z } from "zod";
import type { Json } from "../model/types.js";
import type { DeliverNothingPayload } from "./types.js";

/** The key the runtime adds. It is not in the schema the stage's reply is checked against. */
export const PULL_REQUEST_OUTPUT = "pullRequest";

/** The key an edge reads (`x-ofs.when: { output: delivered, equals: nothing }`). */
export const DELIVERED_OUTPUT = "delivered";
/** Its one value: a stage that delivered a pull request has no such output. */
export const DELIVERED_NOTHING = "nothing";
/** The same in a sentence, with the base's commit: what a later stage and a person read. */
export const REASON_OUTPUT = "nothingDelivered";

const JsonObjectSchema = z.record(z.string(), z.json());

/** What a delivery adds to its stage's outputs; nothing of it for a stage that delivers nothing. */
interface Added {
  pullRequest?: string;
  nothing?: DeliverNothingPayload;
}

/**
 * `outputs` with what the delivery came to: the pull request's URL, or that there was nothing to
 * deliver. These keys are the runtime's, so one the turn wrote is dropped. Without either (a stage
 * that does not deliver, a delivery that did not finish) the outputs are returned as they are, and
 * so are outputs that are not a JSON object — the runtime adds nothing to a shape it did not accept.
 */
export function deliveredOutputs(outputs: Json, added: Added): Json {
  const { pullRequest, nothing } = added;
  if (pullRequest === undefined && nothing === undefined) return outputs;
  const object = JsonObjectSchema.safeParse(outputs);
  if (!object.success) return outputs;
  const {
    [PULL_REQUEST_OUTPUT]: _address,
    [DELIVERED_OUTPUT]: _delivered,
    [REASON_OUTPUT]: _reason,
    ...words
  } = object.data;
  if (nothing === undefined)
    return { ...words, [PULL_REQUEST_OUTPUT]: pullRequest ?? "" };
  return {
    ...words,
    [DELIVERED_OUTPUT]: DELIVERED_NOTHING,
    [REASON_OUTPUT]: `nothing was delivered: the branch holds what ${nothing.base} holds (${nothing.commit})`,
  };
}
