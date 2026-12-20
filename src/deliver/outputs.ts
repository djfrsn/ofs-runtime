/**
 * What a finished delivery adds to the delivering stage's outputs: the pull request it opened or
 * updated (docs/delivery.md). The words of the description are the stage's turn's; these two keys
 * are the runtime's, written after the pull request exists, so a later stage of the task — a
 * command stage that asks GitHub about the review, for one — reads the address from an output
 * instead of guessing it from a branch name.
 */
import { isObject } from "../load/json.js";
import type { Json, JsonObject } from "../model/types.js";

/** The keys the runtime adds. Top-level and scalar, so `{{outputs.<stage>.<key>}}` reads them. */
export interface DeliveredPullRequest extends JsonObject {
  pullRequestUrl: string;
  pullRequestNumber: number;
}

/** The pull request of a finished delivery, as the stage's outputs carry it. */
export function deliveredPullRequest(pr: {
  url: string;
  number: number;
}): DeliveredPullRequest {
  return { pullRequestUrl: pr.url, pullRequestNumber: pr.number };
}

/**
 * The stage's outputs with the delivery's keys on top. Outputs that are not an object (which a
 * delivering stage's never are: the runtime validates them first) are left as they are.
 */
export function withDelivered(
  outputs: Json,
  delivered: DeliveredPullRequest | undefined,
): Json {
  if (delivered === undefined || !isObject(outputs)) return outputs;
  return { ...outputs, ...delivered };
}
