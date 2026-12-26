import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test } from "vitest";
import { CriteriaOpener } from "./criteria.tsx";
import { LineFold } from "./line-fold.tsx";
import { PullChecks, PullWords } from "./pull-checks.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { ReviewCriteria } from "./review-round.tsx";
import { StepMore } from "./stage-body.tsx";
import { StageRow } from "./stage-list.tsx";

/** The line an icon is drawn with. */
const lineOf = (root: ParentNode) =>
  root.querySelector(".kit-icon path")?.getAttribute("d");

const criteria = (open: boolean) => (
  <CriteriaOpener text="Proposed 2" open={open}>
    list
  </CriteriaOpener>
);
const row = (open: boolean) => (
  <StageRow
    name="plan"
    words="Completed"
    end="done"
    fold={{ open, onPress: () => undefined }}
  />
);

const PARTS = {
  "the criteria, closed": criteria(false),
  "the criteria, open": criteria(true),
  "a stage, closed": row(false),
  "a stage, open": row(true),
  "a pull request's description": <PullWords>words</PullWords>,
  "folded checks": <PullChecks tally="No checks">rows</PullChecks>,
  "any list": <LineFold title="Notes">notes</LineFold>,
  "a review's criteria": <ReviewCriteria text="1 of 2 met" rows={[]} />,
  "the runs of a step": <StepMore text="Show 3 runs">{null}</StepMore>,
} satisfies Record<string, ReactNode>;

// The quarter turn is the stylesheet's: `test/browser/next/arrows.test.ts` sees it down.
test.each(Object.entries(PARTS))(
  "%s: its arrow is drawn to the right, for the turn to begin from",
  (_, part) => {
    const right = lineOf(render(<RecordIcon name="more" />).container);
    expect(right).toBeDefined();
    const { container } = render(part);
    const opener = container.querySelector("button, summary");
    expect(opener && lineOf(opener)).toBe(right);
  },
);
