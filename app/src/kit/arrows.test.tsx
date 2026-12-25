import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, test } from "vitest";
import { CriteriaOpener } from "./criteria.tsx";
import { PullFold, PullWords } from "./pull-checks.tsx";
import { RecordIcon } from "./record-icon.tsx";
import { ReviewCriteria } from "./review-round.tsx";
import { StepMore } from "./stage-body.tsx";
import { StageWorkers } from "./stage-list.tsx";

const stay = () => {};

/** The line an icon is drawn with. */
const lineOf = (root: ParentNode) =>
  [...root.querySelectorAll(".kit-icon path")].at(-1)?.getAttribute("d");

const criteria = (open: boolean) => (
  <CriteriaOpener text="Proposed 2" open={open} onOpenChange={stay}>
    list
  </CriteriaOpener>
);
const workers = (open: boolean) => (
  <StageWorkers text="1 worker" more="glance" open={open} onOpenChange={stay}>
    {null}
  </StageWorkers>
);

const PARTS = {
  "the criteria, closed": criteria(false),
  "the criteria, open": criteria(true),
  "a stage, closed": workers(false),
  "a stage, open": workers(true),
  "a stage that cannot be opened": (
    <StageWorkers text="1 worker">{null}</StageWorkers>
  ),
  "a pull request's description": <PullWords>words</PullWords>,
  "folded checks": <PullFold text="1 skipped">rows</PullFold>,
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
