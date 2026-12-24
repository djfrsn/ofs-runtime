// The measures and their values. The host keeps one value of a measure for each task, however many
// pull requests the task opened, so a value is always made of all of them (README.md, "Its numbers").
import { factsOf, iso, isPull, pullOf } from "./observations.js";

const PLUGIN = "example.pull-request-outcomes";
const UNKNOWN_CHARS = 200;

const measure = (name, label, about, more) => ({
  id: `${PLUGIN}/${name}`,
  label,
  about,
  group: "Productivity",
  splits: ["worker", "model", "adapter"],
  ...more,
});
const COUNT = { unit: "count", aggregate: "sum", stack: "Pull requests" };
const MEDIAN = { unit: "duration", aggregate: "median", better: "down" };

export const MEASURES = {
  opened: measure(
    "opened",
    "Opened",
    "Pull requests the factory opened, each counted when it was first delivered.",
    COUNT,
  ),
  shipped: measure(
    "shipped",
    "Shipped",
    "Pull requests that were merged, or closed with a commit on the target branch that ends with their number.",
    { ...COUNT, better: "up" },
  ),
  abandoned: measure(
    "abandoned",
    "Abandoned",
    "Pull requests that were closed and did not land.",
    { ...COUNT, better: "down" },
  ),
  toOpen: measure(
    "request-to-open",
    "Request to open",
    "The median time from the request to the pull request.",
    MEDIAN,
  ),
  toReview: measure(
    "open-to-first-review",
    "Open to first review",
    "The median wait for the first review by somebody who is not the author. A comment is not a review.",
    MEDIAN,
  ),
  toShip: measure(
    "first-review-to-shipped",
    "First review to shipped",
    "The median time from the first review to the pull request being shipped.",
    MEDIAN,
  ),
  reverted: measure(
    "reverted",
    "Reverted",
    "Of the pull requests that shipped, the share that a commit on the target branch reverted within four weeks.",
    { unit: "share", aggregate: "share", better: "down" },
  ),
};

/** The record of a measure for a task: `says` is its value, or in words why there is none yet. */
export const measured = ({ id }, task, at, says) => ({
  record: "measure",
  measure: id,
  task,
  time: iso(at),
  ...(typeof says === "number"
    ? { value: says }
    : { unknown: says.slice(0, UNKNOWN_CHARS) }),
});

export const recordOf = (records, { id }) =>
  records.find((one) => one.record === "measure" && one.measure === id);

/** The pull requests of a task's records, the first opened first. */
export const pullsOf = (records) =>
  records
    .filter(isPull)
    .map(pullOf)
    .toSorted((a, b) => a.openedAt - b.openedAt);

const STILL_OPEN = "the pull request is still open";
const LEFT = "the pull request was abandoned";

/** When the pull requests ended and how many ended so: none is a nought once all are settled. */
function ended(facts, field, { open = STILL_OPEN }) {
  const settled = facts.flatMap((one) => one.shippedAt ?? one.abandonedAt ?? []);
  const times = facts.flatMap((one) => one[field] ?? []);
  if (times.length === 0 && settled.length < facts.length)
    return [facts[0].openedAt, open];
  return [Math.min(...(times.length > 0 ? times : settled)), times.length];
}

function toReview(facts, { open }) {
  const one = facts.find(({ reviewedAt }) => reviewedAt !== undefined);
  if (one !== undefined)
    return [one.reviewedAt, Math.max(0, one.reviewedAt - one.openedAt)];
  const ends = facts.map((f) => f.shippedAt ?? f.abandonedAt);
  return ends.includes(undefined)
    ? [facts[0].openedAt, open ?? "nobody but its author has reviewed it yet"]
    : [Math.min(...ends), "it was closed without a review"];
}

/** Of pull requests of which none has shipped: when to say so, and why there is no value. */
function notShipped(facts, { open = STILL_OPEN }) {
  const left = facts.find(({ abandonedAt }) => abandonedAt !== undefined);
  return left === undefined
    ? [facts[0].openedAt, open]
    : [left.abandonedAt, LEFT];
}

function toShip(facts, why) {
  const landed = facts.filter(({ shippedAt }) => shippedAt !== undefined);
  if (landed.length === 0) return notShipped(facts, why);
  const one = landed.find((f) => f.reviewedAt <= f.shippedAt);
  return one === undefined
    ? [landed[0].shippedAt, "it shipped before anybody had reviewed it"]
    : [one.shippedAt, one.shippedAt - one.reviewedAt];
}

/** It is "not reverted" only once the target branch was read for a revert, and stays so. */
function ofReverted(facts, why, before) {
  const landed = facts.filter(({ shippedAt }) => shippedAt !== undefined);
  if (landed.length === 0) return notShipped(facts, why);
  const at = Math.min(...landed.map(({ shippedAt }) => shippedAt));
  if (landed.some(({ revertedAt }) => revertedAt !== undefined)) return [at, 1];
  if (why.notReverted || before?.value === 0) return [at, 0];
  return [at, why.revert ?? "its target branch was not read for a revert yet"];
}

/**
 * The values of a task that has a pull request, of all that its observations say. `why` is what a
 * look adds, each field optional: `open`, why it is not known what became of one that is not
 * settled; `notReverted`, that a revert was looked for and there is none; `revert`, why that is not
 * known.
 */
export function valuesOf(records, task, why = {}) {
  const facts = pullsOf(records).map((pull) => factsOf(records, pull));
  const before = recordOf(records, MEASURES.reverted);
  return [
    measured(MEASURES.shipped, task, ...ended(facts, "shippedAt", why)),
    measured(MEASURES.abandoned, task, ...ended(facts, "abandonedAt", why)),
    measured(MEASURES.toReview, task, ...toReview(facts, why)),
    measured(MEASURES.toShip, task, ...toShip(facts, why)),
    measured(MEASURES.reverted, task, ...ofReverted(facts, why, before)),
  ];
}
