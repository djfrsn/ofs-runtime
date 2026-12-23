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
import type { CoursePart } from "./course-fold.ts";
import type { ReviewData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** Who reviewed, as the name of the card and of each finding: no person, a model on an adapter. */
export const reviewerWords = (review: ReviewData) =>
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

/** A conflict was met before this visit: the review that follows it is of the resolution too. */
const afterConflict = (visit: CoursePart, task: TaskData) =>
  (task.visits[visit.stage] ?? 0) > 1 && visit.review?.round !== 1;

export function ReviewBody(props: {
  readonly visit: CoursePart;
  readonly review: ReviewData;
  readonly task: TaskData;
}) {
  const { visit, review, task } = props;
  const by = reviewerWords(review);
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
  if (review.verdict === undefined && review.findings.length === 0) return null;
  const met = review.criteria.filter((one) => one.met).length;
  const { reviewer } = review;
  return (
    <>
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
        {(review.tier !== undefined || reviewer !== undefined) && (
          <ReviewLine>
            {review.tier !== undefined && (
              <>
                Risk tier <b>{review.tier}</b>
                {review.tierReasons.length > 0 &&
                  `: ${review.tierReasons.join("; ")}`}
              </>
            )}
            {reviewer?.independence !== undefined &&
              `${review.tier === undefined ? "" : " · "}reviewer ${reviewer.independence}`}
            {reviewer?.escalated === true && " · escalated"}
          </ReviewLine>
        )}
        {review.findings.map((finding) => (
          <ReviewFinding
            key={`${finding.file}:${finding.line}:${finding.description}`}
            by={by}
            at={`${finding.file}:${finding.line}`}
            severity={finding.severity}
            blocks={
              finding.blocks === undefined
                ? undefined
                : finding.blocks === "none"
                  ? "a note, blocks nothing"
                  : `blocks ${finding.blocks}`
            }
            text={finding.description}
          />
        ))}
        {review.criteria.length > 0 && (
          <ReviewCriteria
            text={`${met} of ${plural(review.criteria.length, "criterion").replace("criterions", "criteria")} met`}
            rows={review.criteria}
          />
        )}
      </ReviewCard>
      {review.verdict !== undefined && (
        <DecidedLine
          text="Decided by output"
          code={`verdict = ${review.verdict}`}
          more={review.corrected ? "corrected by the runtime" : undefined}
        />
      )}
      {afterConflict(visit, task) && (
        <ReviewSeen
          title="What the reviewer sees"
          tabs={["Resolution only", "Full diff"]}
          text="Not built yet: the diff the reviewer was given is not stored with the review."
        />
      )}
    </>
  );
}
