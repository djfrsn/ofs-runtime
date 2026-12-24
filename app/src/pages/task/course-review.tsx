/** A review among what happened: what the reviewer found, criterion by criterion and finding by finding. */
import { Link } from "../../kit/link.tsx";
import {
  DecidedLine,
  ReviewCard,
  ReviewCriteria,
  ReviewFinding,
  ReviewLine,
  ReviewSeen,
} from "../../kit/review-round.tsx";
import { Markdown } from "../../markdown.tsx";
import type { CoursePart } from "./course-fold.ts";
import type { ReviewData } from "./depth-reads.ts";

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** Who reviewed, as the name of the card and of each finding: no person, a model on an adapter. */
const reviewerWords = (review: ReviewData) =>
  review.reviewer === undefined
    ? "reviewer"
    : `${review.reviewer.adapter} / ${review.reviewer.model}`;

/** Where the review was posted, or why it was not. */
function Posted({ review }: { readonly review: ReviewData }) {
  const { posted, postFailed } = review;
  if (posted !== undefined)
    return (
      <>
        {" · "}
        <Link
          small
          text={`posted with ${plural(posted.comments, "comment")}`}
          to={{ kind: "outside", url: posted.url }}
        />
      </>
    );
  return ` · ${postFailed === undefined ? "not posted on the pull request" : `not posted: ${postFailed.reason}`}`;
}

/** The place of the diff a review of a resolved merge was given. */
const SEEN = (
  <ReviewSeen
    title="What the reviewer sees"
    tabs={["Resolution only", "Full diff"]}
    text="Not built yet: the diff the reviewer was given is not stored with the review."
  />
);

interface ReviewProps {
  readonly visit: CoursePart;
  readonly review: ReviewData;
}

/** The risk the change was put at, and how far the reviewer is from the one who wrote it. */
function Tier({ review }: { readonly review: ReviewData }) {
  const { reviewer, tier } = review;
  if (tier === undefined && reviewer === undefined) return null;
  const apart = reviewer?.independence;
  return (
    <ReviewLine>
      {tier !== undefined && (
        <>
          Risk tier <b>{tier}</b>
          {review.tierReasons.length > 0 &&
            `: ${review.tierReasons.join("; ")}`}
        </>
      )}
      {apart !== undefined &&
        `${tier === undefined ? "" : " · "}reviewer ${apart}`}
      {reviewer?.escalated === true && " · escalated"}
    </ReviewLine>
  );
}

/** What a finding stands in the way of, as its row says it. */
const blocksWords = (blocks: string | undefined) =>
  blocks === undefined
    ? undefined
    : blocks === "none"
      ? "a note, blocks nothing"
      : `blocks ${blocks}`;

/** The card of a review that was made: its verdict, its findings, its criteria. */
function Made({ review }: { readonly review: ReviewData }) {
  const by = reviewerWords(review);
  const met = review.criteria.filter((one) => one.met).length;
  return (
    <ReviewCard
      source={by}
      title="Review"
      verdict={
        review.verdict === undefined
          ? undefined
          : {
              text: review.verdict,
              tone: review.verdict === "approved" ? "ok" : "fail",
            }
      }
      beside={
        <>
          {plural(review.findings.length, "finding")}
          <Posted review={review} />
        </>
      }
    >
      <Tier review={review} />
      {review.findings.map((finding) => (
        <ReviewFinding
          key={`${finding.file}:${finding.line}:${finding.description}`}
          by={by}
          at={`${finding.file}:${finding.line}`}
          severity={finding.severity}
          blocks={blocksWords(finding.blocks)}
          text={<Markdown text={finding.description} inCard />}
        />
      ))}
      {review.criteria.length > 0 && (
        <ReviewCriteria
          text={`${met} of ${plural(review.criteria.length, "criterion").replace("criterions", "criteria")} met`}
          rows={review.criteria.map((one) => ({
            ...one,
            evidence: <Markdown text={one.evidence} inCard />,
          }))}
        />
      )}
    </ReviewCard>
  );
}

export function ReviewBody({ visit, review }: ReviewProps) {
  if (review.skipped !== undefined)
    return (
      <ReviewCard
        source="review policy"
        title="Review skipped"
        beside="no reviewer was asked"
      >
        <ReviewLine>{review.skipped}</ReviewLine>
      </ReviewCard>
    );
  // A review that has found nothing yet says nothing beyond its stage's row.
  if (review.verdict === undefined && review.findings.length === 0)
    return visit.resolution ? SEEN : null;
  return (
    <>
      <Made review={review} />
      {review.verdict !== undefined && (
        <DecidedLine
          text="Decided by output"
          code={`verdict = ${review.verdict}`}
          more={review.corrected ? "corrected by the runtime" : undefined}
        />
      )}
      {visit.resolution && SEEN}
    </>
  );
}
