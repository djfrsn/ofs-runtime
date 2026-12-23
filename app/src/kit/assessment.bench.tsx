import type { AutonomyAssessmentView } from "../../../src/ui/server/api/autonomy-types.ts";
import {
  noPersonOf,
  panelOf,
  readAssessments,
} from "../pages/settings/autonomy-read.ts";
import {
  ENFORCED,
  LONG_ASSESSMENT,
  NOW,
  SHADOW,
  SHADOW_SPLIT,
  SHADOW_STOPPED,
} from "../pages/settings/seed-autonomy.ts";
import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { AssessmentPanel, DeliveryCard, NoPersonCard } from "./assessment.tsx";
import { UNBROKEN } from "./samples.ts";
import { StageList } from "./stage-list.tsx";

/** A made-up answer, read as a page will read the server's. */
function read(view: AutonomyAssessmentView) {
  const [one] = readAssessments({ assessments: [view] });
  if (one === undefined)
    throw new Error("a made-up assessment that is not read");
  return one;
}

const panel =
  (view: AutonomyAssessmentView, open = false): BenchState["draw"] =>
  () => <AssessmentPanel {...panelOf(read(view))} firstOpen={open} />;

const PANEL_STATES: readonly BenchState[] = [
  { name: "Would not have asked", draw: panel(SHADOW) },
  {
    name: "Would not have asked: why a person is still asked",
    draw: panel(SHADOW, true),
  },
  {
    name: "Would have asked: a rule over the diff",
    draw: panel(SHADOW_STOPPED),
  },
  { name: "Would have asked: a vote for a person", draw: panel(SHADOW_SPLIT) },
  { name: "Long text", draw: panel(LONG_ASSESSMENT, true) },
];

const SAYS = (
  <>
    The description notes that no person was asked, and why: policy{" "}
    <code>no-person-needed</code>, 3 of 3 votes.
  </>
);

const NO_PERSON_STATES: readonly BenchState[] = [
  {
    name: "Kept closed: open",
    draw: (surface) => (
      <StageList label={`Kept closed, open, on ${surface}`}>
        <NoPersonCard {...noPersonOf(read(ENFORCED), NOW)} firstOpen />
      </StageList>
    ),
  },
  {
    name: "Kept closed: folded",
    draw: (surface) => (
      <StageList label={`Kept closed, folded, on ${surface}`}>
        <NoPersonCard {...noPersonOf(read(ENFORCED), NOW)} />
      </StageList>
    ),
  },
  {
    name: "The pull request, with auto-merge on",
    draw: (surface) => (
      <StageList label={`Pull request, on ${surface}`}>
        <DeliveryCard
          number={141}
          head="ofs/document-plugin-api"
          base="main"
          url="https://example.com/pull/141"
          says={SAYS}
          autoMerge
          checks="3 of 4"
        />
      </StageList>
    ),
  },
  {
    name: "The pull request, with auto-merge off",
    draw: (surface) => (
      <StageList label={`Pull request, by hand, on ${surface}`}>
        <DeliveryCard
          number={141}
          head={UNBROKEN}
          base="main"
          says={SAYS}
          autoMerge={false}
        />
      </StageList>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "assessment", title: "Assessment", states: PANEL_STATES },
  { id: "no-person", title: "NoPerson", states: NO_PERSON_STATES },
];
