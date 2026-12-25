import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { Link } from "./link.tsx";
import {
  ReviewCard,
  ReviewCriteria,
  ReviewFinding,
  ReviewLine,
  ReviewSeen,
  ReviewSkipped,
  RoundLine,
} from "./review-round.tsx";
import type { ShownRisk } from "./risk-mark.tsx";
import { ELSEWHERE, LONG, UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

const CRITERIA = [
  { id: "C1", met: true, evidence: "The nightly job builds the index." },
  { id: "C2", met: false, evidence: "No test covers the swap." },
];

const HIGH: ShownRisk = {
  level: "high",
  means: "One reviewer, on a stronger model.",
  why: "It changes package.json, which this factory lists as high risk.",
};

const asked = (surface: string, open: boolean) => (
  <StageList label={`A review, on ${surface}`}>
    <RoundLine text="Review round 1" when="1h 10m ago" />
    <ReviewCard
      verdict={{ text: "changes_requested", tone: "fail" }}
      risk={HIGH}
      by={{ adapter: "codex", model: "gpt-5.6-luna" }}
      blockers={1}
      findings={2}
      open={open}
    >
      <ReviewLine>
        Reviewer other model · <Link small text="Posted" to={ELSEWHERE} />
      </ReviewLine>
      <ReviewFinding
        title="The old index is deleted before the new one is whole."
        place="index.ts:42"
        at="src/jobs/index.ts:42"
        severity="high"
        blocks
        about="High · a criterion is not met"
        text={
          <>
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
        title="The swap is not covered by a test."
        place="swap.ts:118"
        at="src/search/swap.ts:118"
        severity="low"
        blocks={false}
      />
      <ReviewCriteria text="1 of 2 criteria met" rows={CRITERIA} />
    </ReviewCard>
  </StageList>
);

const REVIEW_ROUND_STATES: readonly BenchState[] = [
  {
    name: "changes requested, closed",
    draw: (surface) => asked(surface, false),
  },
  { name: "changes requested", draw: (surface) => asked(surface, true) },
  {
    name: "approved, skipped, and what the reviewer sees",
    draw: (surface) => (
      <StageList label={`Reviews that passed, on ${surface}`}>
        <RoundLine text="Review round 2" when="now" />
        <ReviewCard
          verdict={{ text: "approved", tone: "ok" }}
          risk={{ ...HIGH, level: "medium" }}
          by={{ adapter: "claude-code", model: "claude-sonnet-5-6" }}
          blockers={0}
          findings={0}
        >
          <ReviewLine>Not posted</ReviewLine>
        </ReviewCard>
        <ReviewSkipped why="The log does not say how risky the change is." />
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
          verdict={{ text: "changes_requested", tone: "fail" }}
          risk={HIGH}
          by={{ adapter: UNBROKEN, model: UNBROKEN }}
          blockers={104_566}
          findings={1_320_456}
          open
        >
          <ReviewLine>{LONG}</ReviewLine>
          <ReviewFinding
            title={LONG}
            place={`${UNBROKEN}:1204`}
            at={`${UNBROKEN}:1204`}
            severity="critical"
            blocks
            about={LONG}
            text={UNBROKEN}
          />
          <ReviewCriteria
            text="0 of 1 criteria met"
            rows={[{ id: UNBROKEN, met: false, evidence: LONG }]}
          />
        </ReviewCard>
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "review-round", title: "Review round", states: REVIEW_ROUND_STATES },
];
