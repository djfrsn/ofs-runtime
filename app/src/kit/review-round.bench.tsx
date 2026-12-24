import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { Link } from "./link.tsx";
import {
  DecidedLine,
  ReviewCard,
  ReviewCriteria,
  ReviewFinding,
  ReviewLine,
  ReviewSeen,
  RoundLine,
} from "./review-round.tsx";
import { ELSEWHERE, LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

const CRITERIA = [
  { id: "C1", met: true, evidence: "The nightly job builds the index." },
  { id: "C2", met: false, evidence: "No test covers the swap." },
];

const REVIEW_ROUND_STATES: readonly BenchState[] = [
  {
    name: "changes requested",
    draw: (surface) => (
      <StageList label={`A review, on ${surface}`}>
        <RoundLine text="Review round 1" when="1h 10m ago" />
        <ReviewCard
          source="codex / gpt-terra"
          title="Review"
          verdict={{ text: "changes_requested", tone: "fail" }}
          beside={
            <>
              2 findings · <Link small text="posted" to={ELSEWHERE} />
            </>
          }
        >
          <ReviewLine>
            Risk tier <b>high</b> · touches the save path
          </ReviewLine>
          <ReviewFinding
            by="codex / gpt-terra"
            at="src/jobs/index.ts:42"
            severity="major"
            blocks="blocks the merge"
            text={
              <>
                <p>The old index is deleted before the new one is whole:</p>
                <ol>
                  <li>
                    <code>rebuild()</code> drops the index.
                  </li>
                  <li>A search in between finds nothing.</li>
                </ol>
                <p>
                  <strong>Fix:</strong> swap the two once the new one is there.
                </p>
              </>
            }
          />
          <ReviewFinding
            by="codex / gpt-terra"
            at="src/search/swap.ts:118"
            severity="minor"
            text="The swap is not covered by a test."
          />
          <ReviewCriteria text="1 of 2 criteria met" rows={CRITERIA} />
        </ReviewCard>
        <DecidedLine
          text="Decided by output"
          code="verdict = changes_requested"
        />
      </StageList>
    ),
  },
  {
    name: "approved, skipped, and what the reviewer sees",
    draw: (surface) => (
      <StageList label={`Reviews that passed, on ${surface}`}>
        <RoundLine text="Review round 2" when="now" />
        <ReviewCard
          source="codex / gpt-terra"
          title="Review"
          verdict={{ text: "approved", tone: "ok" }}
          beside="0 findings · not posted"
        />
        <ReviewCard
          source="review policy"
          title="Review skipped"
          beside="no reviewer was asked"
        >
          <ReviewLine>The change is of low risk: documents only.</ReviewLine>
        </ReviewCard>
        <DecidedLine
          text="Decided by output"
          code="verdict = approved"
          more="corrected by the runtime"
        />
        <ReviewSeen
          title="What the reviewer sees"
          tabs={["Resolution only", "Full diff"]}
          text="Not built yet: the diff the reviewer was given is not stored with the review."
        />
      </StageList>
    ),
  },
  {
    name: "long text",
    draw: (surface) => (
      <StageList label={`A review with long text, on ${surface}`}>
        <RoundLine text="Review round 12" when="yesterday" />
        <ReviewCard
          source={UNBROKEN}
          title="Review"
          verdict={{ text: "changes_requested", tone: "fail" }}
          beside={LONG}
        >
          <ReviewLine>{LONG}</ReviewLine>
          <ReviewFinding
            by={UNBROKEN}
            at={`${UNBROKEN}:1204`}
            severity="critical"
            blocks={LONG}
            text={UNBROKEN}
          />
          <ReviewCriteria
            text="0 of 1 criteria met"
            rows={[{ id: UNBROKEN, met: false, evidence: LONG }]}
          />
        </ReviewCard>
        <DecidedLine text="Decided by output" code={UNBROKEN} more={LONG} />
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "review-round", title: "Review round", states: REVIEW_ROUND_STATES },
];
