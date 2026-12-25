/**
 * What the log and the usage limits say of the reviewers a review could have: who reviewed the
 * task before, who was given a review longest ago in this factory, and whose agent is at its limit
 * (docs/review.md, "Reviewers take turns"). `select.ts` chooses by it.
 */
import type { LimitWait } from "../exec/agent-limits.js";
import type { OfsEvent, PayloadMap } from "../exec/events.js";
import type { Store } from "../exec/store.js";
import type { RoleMapping } from "../registry/config.js";
import {
  independence,
  type AuthorModel,
  type ReviewerCandidate,
  type ReviewerChoice,
  type ReviewerStanding,
} from "./select.js";

type Assigned = PayloadMap["review.assigned"];

/** A model on its agent, as the log names a reviewer. */
export type ReviewerRef = Pick<Assigned, "adapter" | "model">;

/** The limit a reviewer's agent is at; undefined while the task may ask it. */
export type LimitOfReviewer = (candidate: ReviewerRef) => LimitWait | undefined;

interface Read extends ReviewerStanding {
  /** When the factory gave it its last review, ISO; undefined when it never did. */
  lastReviewAt: (candidate: ReviewerRef) => string | undefined;
}

const keyOf = ({ adapter, model }: ReviewerRef): string =>
  JSON.stringify([adapter, model]);

/** The candidates without those of an entry that names one of `reviewers`, itself or as its escalation. */
export function notReviewers(
  candidates: readonly ReviewerCandidate[],
  mappings: readonly (RoleMapping | undefined)[],
  reviewers: readonly ReviewerRef[],
): ReviewerCandidate[] {
  const out = new Set(
    reviewers.flatMap((ref) => mappings.flatMap((map) => entryOf(map, ref))),
  );
  return candidates.filter((c) => !out.has(keyOf(c)));
}

/** Whether the model on its agent is one of `reviewers`. */
export const isAmong = (
  reviewers: readonly ReviewerRef[],
  one: ReviewerRef,
): boolean => reviewers.some((ref) => keyOf(ref) === keyOf(one));

/** The models of the role's entry that names this one: its own and its escalation's. */
function entryOf(
  mapping: RoleMapping | undefined,
  reviewer: ReviewerRef,
): string[] {
  const own = keyOf(reviewer);
  const entries = mapping ? [mapping, ...(mapping.candidates ?? [])] : [];
  const models = entries.map(({ adapter, model, escalation }) =>
    [
      { adapter, model },
      ...(escalation ? [{ adapter, ...escalation }] : []),
    ].map((ref) =>
      keyOf({ adapter: ref.adapter ?? adapter, model: ref.model }),
    ),
  );
  return models.find((keys) => keys.includes(own)) ?? [own];
}

export function reviewerStanding(input: {
  store: Store;
  /** The task's log. */
  events: readonly OfsEvent[];
  /** The review stage. */
  stage: string;
  mapping: RoleMapping | undefined;
  limitOf: LimitOfReviewer;
  /** Whose turns are counted: reviews, or checks of merged changes. */
  type: "review.assigned" | "qa.assigned";
}): Read {
  const { store, events, stage, mapping, limitOf, type } = input;
  const last = new Map<string, { seq: number; time: string }>();
  for (const e of store.factoryEventsOf([type])) last.set(keyOf(e.payload), e);
  const before = events.findLast(
    (e) => e.type === "review.assigned" && e.stage === stage,
  );
  // When the risk has risen since, the entry's escalation model is the same reviewer.
  const own =
    before?.type === "review.assigned" ? entryOf(mapping, before.payload) : [];
  return {
    own: (c) => own.includes(keyOf(c)),
    atLimit: (c) => limitOf(c) !== undefined,
    lastReview: (c) => last.get(keyOf(c))?.seq ?? 0,
    lastReviewAt: (c) => last.get(keyOf(c))?.time,
  };
}

/** Who could have been chosen and why this one was, as `review.assigned` records it. */
export function choiceRecord(
  candidates: readonly ReviewerCandidate[],
  author: AuthorModel,
  { why }: ReviewerChoice,
  read: Pick<Read, "lastReviewAt"> & { limitOf: LimitOfReviewer },
): Pick<Assigned, "why" | "candidates"> {
  const listed = candidates.map((c) => {
    const { adapter, model } = c;
    const one: NonNullable<Assigned["candidates"]>[number] = {
      adapter,
      model,
      independence: independence(c, author),
    };
    const at = read.lastReviewAt(c);
    if (at !== undefined) one.lastReviewAt = at;
    const limit = read.limitOf(c);
    if (limit !== undefined)
      one.limit = {
        what: limit.what,
        dueAt: new Date(limit.dueAt).toISOString(),
      };
    return one;
  });
  return { why, candidates: listed };
}
